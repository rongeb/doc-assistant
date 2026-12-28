import postgres from '@fastify/postgres'
import fp from 'fastify-plugin'
import type { Pool } from 'pg'

declare module 'fastify' {
  interface FastifyInstance { db: Pool }
}

/** `db` peut être fournie par les tests ; sinon @fastify/postgres ouvre et ferme le pool. */
export default fp<{ db?: Pool }>(async function database(app, { db }) {
  if (!db) await app.register(postgres, { connectionString: app.config.DATABASE_URL, max: 10 })
  app.decorate('db', db ?? app.pg.pool)
}, { name: 'database', decorators: { fastify: ['config'] } })
