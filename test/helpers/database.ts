import { PGlite } from '@electric-sql/pglite'
import { vector } from '@electric-sql/pglite-pgvector'
import type { Pool } from 'pg'
import { readSchema } from '../../src/db/schema.ts'

/** PostgreSQL en mémoire avec le vrai pgvector : rien à installer pour lancer les tests. */
export async function createDatabase(dimensions: number): Promise<{ db: Pool; applySchema: () => Promise<unknown>; close: () => Promise<void> }> {
  const pglite = await PGlite.create({ extensions: { vector } })
  const applySchema = async () => pglite.exec(await readSchema(dimensions))
  await applySchema()
  const query = (sql: string, params?: unknown[]) => pglite.query(sql, params)

  // Une seule connexion ici : pendant une transaction, les autres requêtes attendent leur tour
  let last: Promise<void> = Promise.resolve()
  function lock(): Promise<() => void> {
    const { promise, resolve } = Promise.withResolvers<void>()
    const previous = last
    last = promise
    return previous.then(() => resolve)
  }
  const db = {
    async query(sql: string, params?: unknown[]) {
      const release = await lock()
      try { return await query(sql, params) } finally { release() }
    },
    async connect() {
      const release = await lock()
      return { query, release }
    },
  } as unknown as Pool
  return { db, applySchema, close: () => pglite.close() }
}
