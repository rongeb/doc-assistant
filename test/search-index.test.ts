// L'index vectoriel sur un corpus assez grand pour servir ; les autres tests n'ont que quelques extraits.
import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import type { Pool, PoolClient } from 'pg'
import { hybridSearch } from '../src/search/hybrid.ts'
import type { Embeddings } from '../src/services/embeddings.ts'
import { createDatabase } from './helpers/database.ts'

const DIMENSIONS = 16
const PER_DOCUMENT = 300
let database: Awaited<ReturnType<typeof createDatabase>>

// Aléa reproductible
let seed = 1
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647 - 0.5
const near = (center: number[], spread: number) => center.map((x) => x + random() * spread)
const SUBJECT = Array.from({ length: DIMENSIONS }, (_, i) => (i === 0 ? 1 : 0))
const ELSEWHERE = Array.from({ length: DIMENSIONS }, (_, i) => (i === 1 ? 1 : 0))

const embeddings = { name: 'fake', dimensions: DIMENSIONS, embed: async () => SUBJECT } as unknown as Embeddings
/** Aucun mot en commun avec les extraits : seule la recherche par le sens répond. */
const search = (db: Pool, filters = {}) => hybridSearch(db, embeddings, 'zzz', filters)

/** La même base, en observant ou en remplaçant les requêtes envoyées. */
const intercept = (query: (client: PoolClient, sql: string, params?: unknown[]) => unknown) => ({
  connect: async () => {
    const client = await database.db.connect()
    return { query: (sql: string, params?: unknown[]) => query(client, sql, params), release: () => client.release() }
  },
}) as unknown as Pool

before(async () => {
  database = await createDatabase(DIMENSIONS)
  const { db } = database
  const documents = [
    { id: 'archived', status: 'archived', collection: 'general', center: SUBJECT, spread: 0.1 },
    { id: 'current', status: 'approved', collection: 'general', center: SUBJECT, spread: 1 },
    { id: 'other-1', status: 'approved', collection: 'other', center: ELSEWHERE, spread: 1 },
    { id: 'other-2', status: 'approved', collection: 'other', center: ELSEWHERE, spread: 1 },
  ]
  for (const { id, status, collection, center, spread } of documents) {
    await db.query(
      `INSERT INTO documents (id, title, collection, document_type, source_type, source_ref, status, content_md, fingerprint)
       VALUES ($1, $1, $3, 'x', 'md', 'x', $2, 'x', 'x')`, [id, status, collection])
    const vectors = Array.from({ length: PER_DOCUMENT }, () => JSON.stringify(near(center, spread)))
    await db.query(
      `INSERT INTO chunks (id, document_id, position, heading_path, content, indexed_content, token_count, embedding, embedding_model)
       SELECT $1 || '#' || n, $1, n, 'x', 'texte', 'texte', 1, v::vector, 'fake' FROM unnest($2::text[]) WITH ORDINALITY AS t(v, n)`,
      [id, vectors])
  }
  await db.query('ANALYZE')
  // Le corpus reste petit : sans cela, PostgreSQL préférerait tout lire puis trier
  await db.query('SET enable_seqscan = off')
  await db.query('SET enable_sort = off')
})
after(() => database.close())

it('la recherche utilise l\'index vectoriel', async () => {
  let plan = ''
  await search(intercept(async (client, sql, params) => {
    if (sql.includes('WITH allowed')) plan = JSON.stringify((await client.query(`EXPLAIN ${sql}`, params)).rows)
    return client.query(sql, params)
  }))
  assert.match(plan, /chunks_embedding_idx/)
  // Calculer d'abord la liste des extraits permis suffirait, sur un vrai corpus, à écarter l'index
  assert.doesNotMatch(plan, /CTE allowed/)
})

it('des documents archivés plus proches de la question ne cachent pas les bons', async () => {
  const found = await search(database.db)
  assert.equal(found.length, 20)
  assert.deepEqual([...new Set(found.map((c) => c.documentId))], ['current'])
})

it('une catégorie éloignée de la question donne quand même ses extraits', async () => {
  const found = await search(database.db, { collection: 'other' })
  assert.equal(found.length, 20)
  assert.ok(found.every((c) => c.documentId.startsWith('other-')))
})

it('avec un pgvector sans parcours itératif, compare tout plutôt que d\'oublier des extraits', async () => {
  let sent = ''
  const found = await search(intercept((client, sql, params) => {
    if (sql.includes('hnsw.iterative_scan')) return { rows: [] }
    sent += sql
    return client.query(sql, params)
  }))
  assert.match(sent, /allowed AS MATERIALIZED/)
  assert.deepEqual(found.map((c) => c.id), (await search(database.db)).map((c) => c.id))
})

it('les réglages de l\'index ne dépassent pas la recherche', async () => {
  const width = async () => (await database.db.query('SHOW hnsw.ef_search')).rows[0]['hnsw.ef_search']
  const initial = await width()
  await search(database.db)
  assert.equal(await width(), initial)
})
