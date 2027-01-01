import type { Pool } from 'pg'
import pgvector from 'pgvector/pg'
import { inServiceSql } from '../db/documents.ts'
import { transaction, type Queryable } from '../db/transaction.ts'
import { DEFAULT_COLLECTION } from '../ingestion/document.ts'
import type { ChunkMetadata } from '../ingestion/indexer.ts'
import type { Embeddings } from '../services/embeddings.ts'

export interface Filters {
  collection?: string    // majuscules sans importance ; « general » cherche partout
  tags?: string[]        // au moins une en commun
  documentTypes?: string[]
  referenceDate?: string       // AAAA-MM-JJ : version en vigueur à cette date (aujourd'hui par défaut)
}

export interface Candidate {
  id: string
  documentId: string
  content: string
  headingPath: string
  section: string | null
  metadata: ChunkMetadata
  scoreDense: number | null
  scoreLexical: number | null
  scoreRrf: number
  scoreRerank?: number         // seulement si le reranker a répondu
}

const K_RRF = 60
/** Places de tête réservées aux extraits les plus proches par le sens. */
const CLOSEST_FIRST = 2

/** Catégorie à laquelle limiter la recherche ; null : tous les documents, ce que fait aussi « general ». */
export const searchScope = (collection?: string | null): string | null =>
  collection && collection.toLowerCase() !== DEFAULT_COLLECTION ? collection : null

function toCandidate(r: Record<string, any>): Candidate {
  return {
    id: r.id,
    documentId: r.document_id,
    content: r.content,
    headingPath: r.heading_path,
    section: r.section,
    metadata: r.metadata,
    scoreDense: r.score_dense ?? null,
    scoreLexical: r.score_lexical ?? null,
    scoreRrf: Number(r.rrf ?? 0),
  }
}

/**
 * L'index vectoriel trouve d'abord les extraits proches, puis le filtre en écarte. Sans parcours itératif, il ne resterait
 * rien si les plus proches sont archivés. Faux si pgvector ne le propose pas (avant 0.8) : on compare alors tout.
 * Réglages limités à la transaction. Le `'[1]'::vector` charge pgvector, qui déclare alors ses réglages.
 */
async function enableVectorIndex(client: Queryable): Promise<boolean> {
  const { rows } = await client.query(`
    SELECT set_config(s.name, 'strict_order', true), set_config('hnsw.ef_search', '200', true)
    FROM pg_settings s, (SELECT '[1]'::vector) loaded
    WHERE s.name = 'hnsw.iterative_scan'`)
  return rows.length > 0
}

/**
 * Recherche sémantique et plein texte, fusionnées par Reciprocal Rank Fusion.
 * Les extraits les plus proches par le sens passent devant : sinon, des mots courants suffisent à les évincer.
 */
export async function hybridSearch(
  db: Pool, embeddings: Embeddings, question: string, filters: Filters = {}, limit = 20,
): Promise<Candidate[]> {
  const vector = await embeddings.embed(question)
  const { rows } = await transaction(db, async (client) => {
    // Calculée à part (MATERIALIZED), la liste des extraits permis empêche PostgreSQL d'utiliser l'index vectoriel
    const materialized = await enableVectorIndex(client) ? 'NOT MATERIALIZED' : 'MATERIALIZED'
    return client.query(`
      WITH allowed AS ${materialized} (
        SELECT c.id
        FROM chunks c JOIN documents d ON d.id = c.document_id
        WHERE ${inServiceSql('COALESCE($4::date, current_date)')}
          AND ($1::text   IS NULL OR lower(d.collection) = lower($1))
          AND ($2::text[] IS NULL OR d.tags && $2)
          AND ($3::text[] IS NULL OR d.document_type = ANY($3))
      ),
      dense AS (
        SELECT c.id,
               ROW_NUMBER() OVER (ORDER BY c.embedding <=> $5::vector) AS rank,
               1 - (c.embedding <=> $5::vector) AS score
        FROM chunks c
        WHERE c.id IN (SELECT id FROM allowed)
        ORDER BY c.embedding <=> $5::vector
        LIMIT 50
      ),
      -- Un seul mot commun suffit (OU) : une question entière ne figure jamais telle quelle dans un extrait.
      -- Le dictionnaire français écarte « le » ou « pour », mais pas « how » ou « can », présents dans tout texte anglais
      query AS (
        SELECT replace(plainto_tsquery('french', string_agg(word, ' '))::text, '&', '|')::tsquery AS q
        FROM regexp_split_to_table($6, '\\s+') AS word
        WHERE to_tsvector('english', word) <> ''
      ),
      lexical AS (
        SELECT c.id,
               ROW_NUMBER() OVER (ORDER BY ts_rank_cd(c.tsv, q) DESC) AS rank,
               ts_rank_cd(c.tsv, q) AS score
        FROM chunks c, query
        WHERE c.id IN (SELECT id FROM allowed) AND c.tsv @@ q
        ORDER BY score DESC
        LIMIT 50
      ),
      fusion AS (
        SELECT COALESCE(d.id, l.id) AS id,
               COALESCE(d.rank <= ${CLOSEST_FIRST}, false) AS closest,
               COALESCE(1.0 / ($7::int + d.rank), 0) + COALESCE(1.0 / ($7::int + l.rank), 0) AS rrf,
               d.score AS score_dense,
               l.score AS score_lexical
        FROM dense d FULL OUTER JOIN lexical l ON l.id = d.id
      )
      SELECT c.id, c.document_id, c.content, c.heading_path, c.section, c.metadata,
             f.score_dense, f.score_lexical, f.rrf
      FROM fusion f JOIN chunks c ON c.id = f.id
      ORDER BY f.closest DESC, f.rrf DESC, c.id
      LIMIT $8::int`,
    [searchScope(filters.collection), filters.tags ?? null, filters.documentTypes ?? null,
      filters.referenceDate ?? null, pgvector.toSql(vector), question, K_RRF, limit])
  })
  return rows.map(toCandidate)
}

/**
 * Ajoute les sections citées dans `related_references` des extraits retenus :
 * '2.3' vise le même document, 'autre-document#2.3' un autre, s'il est en vigueur à la même date que la recherche.
 */
export async function addRelatedReferences(
  db: Pool, retained: Candidate[], { referenceDate }: Pick<Filters, 'referenceDate'> = {}, maximum = 3,
): Promise<Candidate[]> {
  const key = (documentId: string, section: string | null) => `${documentId}#${section}`
  const present = new Set(retained.map((c) => key(c.documentId, c.section)))
  const missing = new Set(
    retained.flatMap((c) => c.metadata.related_references.map((r) => (r.includes('#') ? r : key(c.documentId, r))))
      .filter((r) => !present.has(r)),
  )
  if (missing.size === 0) return retained

  const { rows } = await db.query(
    `SELECT c.id, c.document_id, c.content, c.heading_path, c.section, c.metadata
     FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE ${inServiceSql('COALESCE($3::date, current_date)')} AND c.document_id || '#' || c.section = ANY($1)
     ORDER BY c.document_id, c.position
     LIMIT $2::int`,
    [[...missing], maximum, referenceDate ?? null],
  )
  return [...retained, ...rows.map(toCandidate)]
}
