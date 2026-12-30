import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { archiveDocument, deleteDocument, listDocuments, SEARCH_PAGE_SIZE, SEARCH_STATUSES, searchDocuments } from '../db/documents.ts'
import { DocumentId, ErrorBody, UnknownDocument } from './schemas.ts'

const Nullable = Type.Union([Type.String(), Type.Null()])
const Found = Type.Object({
  documentId: Type.String(), revisionId: Nullable, title: Type.String(), source: Type.String(), collection: Type.String(),
  status: Type.String(), authorName: Nullable, versionCount: Type.Integer(), updatedAt: Type.String(),
})
const Done = { 204: Type.Null(), '4xx': ErrorBody }

/** Documents en service ou archivés. */
const documentRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('contributor', 'admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })
  const admin = app.requireRole('admin')

  app.get('/', {
    schema: {
      response: {
        200: Type.Array(Type.Object({
          id: Type.String(), title: Type.String(), collection: Type.String(), status: Type.String(), versionCount: Type.Integer(), updatedAt: Type.String(),
        })),
        '4xx': ErrorBody,
      },
    },
  }, async () => listDocuments(db))

  /** Tous les états ; un contributeur n'y trouve que ses versions et les documents publiés ou archivés. */
  app.get('/search', {
    schema: {
      querystring: Type.Object({
        q: Type.String({ maxLength: 200, default: '' }),
        status: Type.Optional(Type.Enum(SEARCH_STATUSES)),
        collection: Type.Optional(Type.String({ minLength: 1, maxLength: 200 })),
        page: Type.Integer({ minimum: 1, maximum: 10_000, default: 1 }),
      }),
      response: { 200: Type.Object({ total: Type.Integer(), pageSize: Type.Integer(), items: Type.Array(Found) }), '4xx': ErrorBody },
    },
  }, async (req) => {
    const { page, ...filters } = req.query
    return { ...await searchDocuments(db, req.user!.role === 'admin' ? null : req.user!.id, filters, page), pageSize: SEARCH_PAGE_SIZE }
  })

  /** Archivé, un document cesse aussitôt de servir aux réponses ; ses extraits restent, il peut être rétabli. */
  app.post('/archive', {
    onRequest: admin,
    schema: { body: Type.Object({ documentId: DocumentId, archived: Type.Boolean() }), response: Done },
  }, async (req, reply) => {
    if (!await archiveDocument(db, req.user!.id, req.body.documentId, req.body.archived)) throw new UnknownDocument()
    return reply.code(204).send(null)
  })

  /** Définitif, versions et fichiers d'origine compris. L'identifiant contient des « / » : il passe dans le corps. */
  app.post('/delete', {
    onRequest: admin,
    schema: { body: Type.Object({ documentId: DocumentId }), response: Done },
  }, async (req, reply) => {
    if (!await deleteDocument(db, req.user!.id, req.body.documentId)) throw new UnknownDocument()
    return reply.code(204).send(null)
  })
}
export default documentRoutes
