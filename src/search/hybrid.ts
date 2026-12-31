import type { Pool } from 'pg'
import pgvector from 'pgvector/pg'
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

/** Recherche sémantique et plein texte, fusionnées par Reciprocal Rank Fusion. */
export async function hybridSearch(
  db: Pool, embeddings: Embeddings, question: string, filters: Filters = {}, limit = 20,
): Promise<Candidate[]> {
  const vector = await embeddings.embed(question)
  const { rows } = await db.query(`
    WITH allowed AS (
      SELECT c.id
      FROM chunks c JOIN documents d ON d.id = c.document_id
      WHERE d.status = 'approved'
        AND ($1::text   IS NULL OR lower(d.collection) = lower($1))
        AND ($2::text[] IS NULL OR d.tags && $2)
        AND ($3::text[] IS NULL OR d.document_type = ANY($3))
        AND (d.effective_date     IS NULL OR d.effective_date     <= COALESCE($4::date, current_date))
        AND (d.expiry_date IS NULL OR d.expiry_date >= COALESCE($4::date, current_date))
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
    -- Un seul mot commun suffit (OU) : une question entière ne figure jamais telle quelle dans un extrait
    query AS (SELECT replace(plainto_tsquery('french', $6)::text, '&', '|')::tsquery AS q),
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
             COALESCE(1.0 / ($7::int + d.rank), 0) + COALESCE(1.0 / ($7::int + l.rank), 0) AS rrf,
             d.score AS score_dense,
             l.score AS score_lexical
      FROM dense d FULL OUTER JOIN lexical l ON l.id = d.id
    )
    SELECT c.id, c.document_id, c.content, c.heading_path, c.section, c.metadata,
           f.score_dense, f.score_lexical, f.rrf
    FROM fusion f JOIN chunks c ON c.id = f.id
    ORDER BY f.rrf DESC, c.id
    LIMIT $8::int`,
  [searchScope(filters.collection), filters.tags ?? null, filters.documentTypes ?? null,
    filters.referenceDate ?? null, pgvector.toSql(vector), question, K_RRF, limit])
  return rows.map(toCandidate)
}

/**
 * Ajoute les sections citées dans `related_references` des extraits retenus :
 * '2.3' vise le même document, 'autre-document#2.3' un autre.
 */
export async function addRelatedReferences(db: Pool, retained: Candidate[], maximum = 3): Promise<Candidate[]> {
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
     WHERE d.status = 'approved' AND c.document_id || '#' || c.section = ANY($1)
     ORDER BY c.document_id, c.position
     LIMIT $2::int`,
    [[...missing], maximum],
  )
  return [...retained, ...rows.map(toCandidate)]
}
