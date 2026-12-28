import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { recordEvent } from '../db/events.ts'
import { transaction } from '../db/transaction.ts'
import { ErrorBody } from './schemas.ts'

const UnknownDocument = createError('UNKNOWN_DOCUMENT', 'Unknown document', 404)

/** Documents en service ou archivés. */
const documentRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('contributor', 'admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })

  app.get('/', {
    schema: {
      response: {
        200: Type.Array(Type.Object({
          id: Type.String(), title: Type.String(), collection: Type.String(), status: Type.String(), updatedAt: Type.String(),
        })),
        '4xx': ErrorBody,
      },
    },
  }, async () => {
    const { rows } = await db.query(
      `SELECT id, title, collection, status, updated_at FROM documents WHERE status <> 'draft' ORDER BY title, id`)
    return rows.map((r) => ({ id: r.id, title: r.title, collection: r.collection, status: r.status, updatedAt: r.updated_at.toISOString() }))
  })

  /** Archivé, un document cesse aussitôt de servir aux réponses ; ses extraits restent, il peut être rétabli. */
  app.post('/archive', {
    onRequest: app.requireRole('admin'),
    schema: {
      body: Type.Object({ documentId: Type.String(), archived: Type.Boolean() }),
      response: { 204: Type.Null(), '4xx': ErrorBody },
    },
  }, async (req, reply) => {
    const { documentId, archived } = req.body
    await transaction(db, async (client) => {
      const { rows } = await client.query(
        'UPDATE documents SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id',
        [documentId, archived ? 'archived' : 'approved', archived ? 'approved' : 'archived'])
      if (!rows.length) throw new UnknownDocument()
      await recordEvent(client, req.user!.id, archived ? 'document_archived' : 'document_restored', documentId)
    })
    return reply.code(204).send(null)
  })
}
export default documentRoutes
