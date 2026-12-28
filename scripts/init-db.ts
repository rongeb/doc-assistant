// Crée les tables (sans effet si elles existent déjà).
import pg from 'pg'
import { loadConfig } from '../src/config.ts'
import { readSchema } from '../src/db/schema.ts'

const config = loadConfig()
const db = new pg.Client({ connectionString: config.DATABASE_URL })
await db.connect()
try {
  await db.query(await readSchema(config.EMBEDDING_DIMS))
  console.log(`Database ready (${config.EMBEDDING_DIMS} dimensions)`)
} finally {
  await db.end()
}
