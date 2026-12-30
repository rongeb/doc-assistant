// npm run corpus:index [-- --force]
import pg from 'pg'
import { loadConfig } from '../src/config.ts'
import { resolveCollection } from '../src/db/collections.ts'
import { wasDeleted } from '../src/db/documents.ts'
import { checkStructure, canApprove } from '../src/ingestion/checks.ts'
import { walkCorpus } from '../src/ingestion/corpus.ts'
import { DEFAULT_COLLECTION } from '../src/ingestion/document.ts'
import { indexDocument } from '../src/ingestion/indexer.ts'
import { createServices } from '../src/services/index.ts'

const config = loadConfig()
const { embeddings } = createServices(config)
const db = new pg.Pool({ connectionString: config.DATABASE_URL })
const force = process.argv.includes('--force')
const summary = { indexed: 0, unchanged: 0, error: 0 }

for await (const entry of walkCorpus()) {
  try {
    if ('error' in entry) throw new Error(entry.error)
    const { meta, markdown } = entry.document
    if (meta.status === 'approved' && !canApprove(checkStructure(markdown), meta.accepted_alerts)) {
      throw new Error('unresolved alerts (npm run corpus:check)')
    }
    // Validé dans l'interface : c'est la base qui fait foi, pas le fichier
    const { rows } = await db.query(`SELECT 1 FROM revisions WHERE document_id = $1 AND status = 'approved' LIMIT 1`, [meta.id])
    if (rows.length && !force) {
      summary.unchanged++
      console.log(`skipped    ${meta.id} (managed in the interface; --force to overwrite)`)
      continue
    }
    if (!force && await wasDeleted(db, meta.id)) {
      summary.unchanged++
      console.log(`skipped    ${meta.id} (deleted in the interface; --force to publish it again)`)
      continue
    }
    const collection = await resolveCollection(db, meta.collection)
    if (collection === null) throw new Error(`unknown category "${meta.collection}": create it on the Categories page, or use "${DEFAULT_COLLECTION}"`)
    const { status, chunkCount } = await indexDocument(db, embeddings, { meta: { ...meta, collection }, markdown }, { force })
    summary[status]++
    console.log(status === 'indexed' ? `indexed    ${meta.id} (${chunkCount} chunks, ${meta.status})` : `unchanged  ${meta.id}`)
  } catch (e) {
    summary.error++
    console.error(`ERROR      ${entry.path}: ${(e as Error).message}`)
  }
}
await db.end()
console.log(`${summary.indexed} indexed, ${summary.unchanged} unchanged, ${summary.error} error(s)`)
process.exitCode = summary.error ? 1 : 0
