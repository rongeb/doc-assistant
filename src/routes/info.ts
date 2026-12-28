import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { listCollections } from '../db/documents.ts'
import { LocaleSchema } from '../locales.ts'

const Info = Type.Object({
  name: Type.String(),
  description: Type.String(),
  suggestions: Type.Array(Type.String()),
  contact: Type.Optional(Type.Object({ label: Type.String(), url: Type.String() })),
})

const infoRoutes: FastifyPluginAsyncTypebox = async (app) => {
  /** Ce que le front doit savoir de l'assistant : le schéma ne laisse pas sortir le reste. */
  app.get('/info', {
    schema: { querystring: Type.Object({ locale: LocaleSchema }), response: { 200: Info } },
  }, async (req) => app.assistant.locales[req.query.locale])

  /** Thèmes que le visiteur peut choisir. */
  app.get('/collections', { schema: { response: { 200: Type.Array(Type.String()) } } }, async () => listCollections(app.db))

  app.get('/health', {
    config: { rateLimit: false },
    schema: { response: { 200: Type.Object({ status: Type.Literal('ok') }) } },
  }, async () => {
    await app.db.query('SELECT 1')
    return { status: 'ok' as const }
  })
}
export default infoRoutes
