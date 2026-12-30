import createError from '@fastify/error'
import multipart from '@fastify/multipart'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import type { FastifyRequest } from 'fastify'
import { Type } from 'typebox'
import type { User } from '../auth/users.ts'
import {
  approveRevision, createRevision, deleteRevision, findRevision, freeDocumentId, listRevisions, rejectRevision,
  submitRevision, updateRevision, type NewRevision, type Revision,
} from '../db/revisions.ts'
import { FORMATS, isSupported, type Draft } from '../ingestion/convert.ts'
import { MetadataSchema } from '../ingestion/document.ts'
import { checkTextLength, ServerBusy, TooComplex } from '../ingestion/errors.ts'
import { DocumentId, ErrorBody, IdParams, UnknownCollection, UnknownDocument } from './schemas.ts'

const NoFile = createError('NO_FILE', 'No file received', 400)
const UnsupportedFormat = createError('UNSUPPORTED_FORMAT', `Accepted formats: ${FORMATS.join(', ')}`, 415)
const Stale = createError('STALE_REVISION', 'Changed since you opened it', 409)
const AlertsNotAccepted = createError('ALERTS_NOT_ACCEPTED', 'Alerts must be accepted explicitly', 409)
const IndexingFailed = createError('INDEXING_FAILED', 'Indexing failed, nothing was published', 502)

const Nullable = Type.Union([Type.String(), Type.Null()])
const Summary = Type.Object({
  id: Type.String(), documentId: Type.String(), title: Type.String(), status: Type.String(), alertCount: Type.Integer(),
  authorId: Type.String(), authorName: Type.String(), updatedAt: Type.String(),
})
const Detail = Type.Object({
  ...Summary.properties,
  lockVersion: Type.Integer(), meta: Type.Any(), markdown: Type.String(),
  alerts: Type.Array(Type.Object({ code: Type.String(), params: Type.Any(), message: Type.String() })),
  sourceName: Nullable, sourceText: Nullable, reviewerName: Nullable, rejectionReason: Nullable,
  events: Type.Array(Type.Object({ at: Type.String(), action: Type.String(), userName: Nullable, own: Type.Boolean(), automatic: Type.Boolean() })),
})
const Created = Type.Object({ id: Type.String() })
const Done = { 204: Type.Null(), '4xx': ErrorBody, '5xx': ErrorBody }

// Ce que l'interface peut modifier ; l'état et la validation sont posés par le serveur
const EditableMeta = Type.Object(Object.fromEntries(
  (['title', 'collection', 'document_type', 'tags', 'synonyms', 'related_references', 'doc_version', 'effective_date', 'expiry_date', 'public_url'] as const)
    .map((k) => [k, MetadataSchema.properties[k]])), { additionalProperties: false })
const Lock = { lockVersion: Type.Integer({ minimum: 1 }) }
const Destination = {
  /** Le dépôt devient une nouvelle version de ce document, et garde sa catégorie. */
  documentId: Type.Optional(DocumentId),
  collection: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
}

/** Du dépôt à la validation. Un contributeur ne voit que ses propres versions. */
const revisionRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db, processor, services: { embeddings } } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('contributor', 'admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })
  await app.register(multipart, { limits: { fileSize: 20 * 1024 * 1024, files: 1 } })
  const admin = app.requireRole('admin')

  /** Même réponse pour « n'existe pas » et « appartient à quelqu'un d'autre ». */
  async function load(user: User, id: string): Promise<Revision> {
    const revision = await findRevision(db, id)
    if (!revision || (user.role !== 'admin' && revision.authorId !== user.id)) throw new UnknownDocument()
    return revision
  }

  app.get('/', { schema: { response: { 200: Type.Array(Summary), '4xx': ErrorBody } } },
    async (req) => listRevisions(db, req.user!.role === 'admin' ? null : req.user!.id))

  app.get('/:id', { schema: { params: IdParams, response: { 200: Detail, '4xx': ErrorBody } } }, async (req) => {
    const revision = await load(req.user!, req.params.id)
    const { rows } = await db.query(
      `SELECT e.at, e.action, e.detail, u.name FROM events e LEFT JOIN users u ON u.id = e.user_id WHERE e.target = $1 ORDER BY e.id`,
      [revision.id])
    return { ...revision, events: rows.map((e) => ({ at: e.at.toISOString(), action: e.action, userName: e.name, own: e.detail.own === true, automatic: e.detail.automatic === true })) }
  })

  /** Dépôt d'un fichier ; avec `documentId`, comme nouvelle version de ce document. */
  app.post('/', {
    schema: {
      querystring: Type.Object(Destination),
      response: { 201: Created, '4xx': ErrorBody, '5xx': ErrorBody },
    },
  }, async (req, reply) => {
    const file = await req.file()
    if (!file) throw new NoFile()
    if (!isSupported(file.filename)) throw new UnsupportedFormat()
    const content = await file.toBuffer()
    const previous = await loadPrevious(req.query.documentId)

    const converted = await processor.convertFile(content, file.filename)
    return reply.code(201).send({ id: await saveDraft(req.user!, converted, previous, req.query.collection, file.filename, content) })
  })

  /** Même circuit pour une page web : le serveur la télécharge, sans jamais joindre une adresse interne. */
  app.post('/from-url', {
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    schema: {
      body: Type.Object({ url: Type.String({ minLength: 1, maxLength: 2000 }), ...Destination }),
      response: { 201: Created, '4xx': ErrorBody, '5xx': ErrorBody },
    },
  }, async (req, reply) => {
    const previous = await loadPrevious(req.body.documentId)
    const page = await app.fetchPage(req.body.url)
    const draft = await processor.convertPage(page.html, page.url)
    return reply.code(201).send({ id: await saveDraft(req.user!, draft, previous, req.body.collection, `${draft.meta.id}.html`, page.content) })
  })

  async function loadPrevious(documentId: string | undefined) {
    if (!documentId) return null
    const previous = await publishedMeta(documentId)
    if (!previous) throw new UnknownDocument()
    return previous
  }

  /** Une nouvelle version garde le classement de la précédente. */
  async function saveDraft(
    user: User, { meta: fresh, markdown, sourceText, alerts }: Draft, previous: Awaited<ReturnType<typeof loadPrevious>>,
    collection: string | undefined, sourceName: string, sourceFile: Buffer,
  ): Promise<string> {
    const { source_type, source_ref, public_url } = fresh
    const meta = previous
      ? { ...previous, source_type, source_ref, ...(public_url && { public_url }) }
      : { ...fresh, id: await freeDocumentId(db, fresh.id), ...(collection && { collection }) }
    return create(user, { meta, markdown, sourceText, alerts, sourceName, sourceFile })
  }

  async function create(user: User, revision: NewRevision): Promise<string> {
    checkTextLength(revision.markdown)          // avant tout enregistrement : un brouillon trop long ne pourrait plus être modifié
    const id = await createRevision(db, user.id, revision)
    if (!id) throw new UnknownCollection()
    return id
  }

  /** Nouvelle version à partir du texte en service. */
  app.post('/from-document', {
    schema: { body: Type.Object({ documentId: DocumentId }), response: { 201: Created, '4xx': ErrorBody } },
  }, async (req, reply) => {
    const { documentId } = req.body
    const meta = await publishedMeta(documentId)
    if (!meta) throw new UnknownDocument()
    const { rows: [doc] } = await db.query('SELECT content_md FROM documents WHERE id = $1', [documentId])
    return reply.code(201).send({ id: await create(req.user!, { meta, markdown: doc.content_md }) })
  })

  async function publishedMeta(documentId: string) {
    const { rows: [doc] } = await db.query('SELECT meta FROM documents WHERE id = $1', [documentId])
    if (!doc) return null
    const { approved_by: _by, approval_date: _date, ...meta } = doc.meta
    return { ...meta, status: 'draft', accepted_alerts: [] }
  }

  app.put('/:id', {
    schema: {
      params: IdParams,
      body: Type.Object({ ...Lock, meta: EditableMeta, markdown: Type.String({ minLength: 1 }) }),
      response: Done,
    },
    bodyLimit: 8 * 1024 * 1024,
  }, async (req, reply) => {
    const markdown = req.body.markdown.trim()
    checkTextLength(markdown)
    const revision = await load(req.user!, req.params.id)
    const { id, source_type, source_ref, status, accepted_alerts } = revision.meta
    const meta = { ...req.body.meta, id, source_type, source_ref, status, accepted_alerts } as Revision['meta']
    const outcome = await updateRevision(db, req.user!.id, revision, req.body.lockVersion, meta, markdown)
    if (outcome === 'unknownCollection') throw new UnknownCollection()
    if (outcome === 'stale') throw new Stale()
    return reply.code(204).send(null)
  })

  /** Publie aussitôt si un administrateur l'a choisi, pour ses propres dépôts et sans aucune alerte. */
  app.post('/:id/submit', { schema: { params: IdParams, body: Type.Object(Lock), response: Done } }, async (req, reply) => {
    const user = req.user!
    const revision = await load(user, req.params.id)
    if (!await submitRevision(db, user.id, revision.id, req.body.lockVersion)) throw new Stale()
    if (user.role === 'admin' && user.autoApprove && revision.authorId === user.id) {
      const submitted = await load(user, revision.id)
      // Verrou relu : ce qui est publié est exactement ce dont les alertes viennent d'être vérifiées
      if (submitted.status === 'submitted' && !submitted.alerts.length) await publish(req, submitted, { automatic: true })
    }
    return reply.code(204).send(null)
  })

  app.delete('/:id', { schema: { params: IdParams, response: Done } }, async (req, reply) => {
    const revision = await load(req.user!, req.params.id)
    if (!await deleteRevision(db, req.user!.id, revision.id)) throw new Stale()
    return reply.code(204).send(null)
  })

  app.post('/:id/reject', {
    onRequest: admin,
    schema: { params: IdParams, body: Type.Object({ ...Lock, reason: Type.String({ minLength: 1, maxLength: 1000 }) }), response: Done },
  }, async (req, reply) => {
    const revision = await load(req.user!, req.params.id)
    if (!await rejectRevision(db, req.user!.id, revision.id, req.body.lockVersion, req.body.reason)) throw new Stale()
    return reply.code(204).send(null)
  })

  async function publish(req: FastifyRequest, revision: Revision, options?: { automatic: boolean }): Promise<void> {
    let approved: boolean
    try {
      approved = await approveRevision(db, { embeddings, chunk: processor.chunk }, req.user!, revision, revision.lockVersion, options)
    } catch (err) {
      if (err instanceof TooComplex || err instanceof ServerBusy) throw err
      req.log.error({ err, revision: revision.id }, 'Indexing failed')
      throw new IndexingFailed()
    }
    if (!approved) throw new Stale()
  }

  /** Répond une fois le document réellement indexé. */
  app.post('/:id/approve', {
    onRequest: admin,
    schema: { params: IdParams, body: Type.Object({ ...Lock, acceptAlerts: Type.Boolean({ default: false }) }), response: Done },
  }, async (req, reply) => {
    const revision = await load(req.user!, req.params.id)
    const { lockVersion, acceptAlerts } = req.body
    if (revision.status !== 'submitted' || revision.lockVersion !== lockVersion) throw new Stale()
    if (revision.alerts.length && !acceptAlerts) throw new AlertsNotAccepted()
    await publish(req, revision)
    return reply.code(204).send(null)
  })

  /** Toujours en téléchargement : un fichier HTML déposé ne doit jamais s'exécuter sur ce site. */
  app.get('/:id/source', { schema: { params: IdParams } }, async (req, reply) => {
    const revision = await load(req.user!, req.params.id)
    const { rows: [row] } = await db.query('SELECT source_file FROM revisions WHERE id = $1', [revision.id])
    if (!row?.source_file) throw new UnknownDocument()
    return reply.type('application/octet-stream')
      .header('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(revision.sourceName!).replace(/['()*]/g, '_')}`)
      .send(Buffer.from(row.source_file))
  })
}
export default revisionRoutes
