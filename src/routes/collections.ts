import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { createCollection, deleteCollection, listCollections, renameCollection } from '../db/collections.ts'
import { ErrorBody, IdParams, UnknownCollection } from './schemas.ts'

const CollectionTaken = createError('COLLECTION_TAKEN', 'This category name is already used', 409)

const Name = Type.Object({ name: Type.String({ minLength: 1, maxLength: 100, pattern: '\\S' }) })
const Done = { 204: Type.Null(), '4xx': ErrorBody }

/** Catégories de documents : tous ceux qui déposent les choisissent, les administrateurs les gèrent. */
const collectionRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('contributor', 'admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })
  const admin = app.requireRole('admin')

  app.get('/all', {
    schema: {
      response: {
        200: Type.Array(Type.Object({ id: Type.String(), name: Type.String(), isDefault: Type.Boolean(), documentCount: Type.Integer() })),
        '4xx': ErrorBody,
      },
    },
  }, async () => listCollections(db))

  app.post('/', {
    onRequest: admin, schema: { body: Name, response: { 201: Type.Object({ id: Type.String() }), '4xx': ErrorBody } },
  }, async (req, reply) => {
    const id = await createCollection(db, req.user!.id, req.body.name.trim())
    if (!id) throw new CollectionTaken()
    return reply.code(201).send({ id })
  })

  /** S'applique aussitôt à tous les documents, sans nouvelle validation. */
  app.patch('/:id', { onRequest: admin, schema: { params: IdParams, body: Name, response: Done } }, async (req, reply) => {
    const outcome = await renameCollection(db, req.user!.id, req.params.id, req.body.name.trim())
    if (outcome === 'taken') throw new CollectionTaken()
    if (outcome === 'unknown') throw new UnknownCollection()
    return reply.code(204).send(null)
  })

  app.delete('/:id', {
    onRequest: admin, schema: { params: IdParams, querystring: Type.Object({ moveTo: Type.String({ format: 'uuid' }) }), response: Done },
  }, async (req, reply) => {
    if (!await deleteCollection(db, req.user!.id, req.params.id, req.query.moveTo)) throw new UnknownCollection()
    return reply.code(204).send(null)
  })
}
export default collectionRoutes
