import type { Pool } from 'pg'
import { recordEvent } from './events.ts'
import type { RevisionStatus } from './revisions.ts'
import { transaction, type Queryable } from './transaction.ts'

/** Document `d` approuvé et en vigueur à cette date, donnée en SQL. */
export const inServiceSql = (date: string) => `d.status = 'approved'
  AND (d.effective_date IS NULL OR d.effective_date <= ${date})
  AND (d.expiry_date IS NULL OR d.expiry_date >= ${date})`

/** Document `d` qui sert aux réponses aujourd'hui. */
export const IN_SERVICE_SQL = inServiceSql('current_date')

export interface PublishedDocument {
  id: string
  title: string
  collection: string
  status: 'approved' | 'archived'
  /** Versions déposées dans l'interface, brouillons compris. */
  versionCount: number
  updatedAt: string
}

/** Catégories des documents en service, dans leur écriture la plus courante : « java » et « Java » n'en font qu'une. */
export async function listCollectionsInService(db: Pool): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT mode() WITHIN GROUP (ORDER BY d.collection) AS name FROM documents d
     WHERE ${IN_SERVICE_SQL} GROUP BY lower(d.collection) ORDER BY lower(d.collection)`)
  return rows.map((r) => r.name)
}

/** Documents en service ou archivés. */
export async function listDocuments(db: Pool): Promise<PublishedDocument[]> {
  const { rows } = await db.query(
    `SELECT d.id, d.title, d.collection, d.status, d.updated_at,
            (SELECT count(*)::int FROM revisions r WHERE r.document_id = d.id) AS versions
     FROM documents d WHERE d.status <> 'draft' ORDER BY d.title, d.id`)
  return rows.map((r) => ({
    id: r.id, title: r.title, collection: r.collection, status: r.status, versionCount: r.versions, updatedAt: r.updated_at.toISOString(),
  }))
}

/** Faux si le document n'existe pas ou est déjà dans cet état. */
export async function archiveDocument(db: Pool, userId: string, id: string, archived: boolean): Promise<boolean> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      'UPDATE documents SET status = $2, updated_at = now() WHERE id = $1 AND status = $3 RETURNING id',
      [id, archived ? 'archived' : 'approved', archived ? 'approved' : 'archived'])
    if (!rows.length) return false
    await recordEvent(client, userId, archived ? 'document_archived' : 'document_restored', id)
    return true
  })
}

/** Supprime définitivement le document, ses extraits, toutes ses versions et leurs fichiers. L'historique reste. */
export async function deleteDocument(db: Pool, userId: string, id: string): Promise<boolean> {
  return transaction(db, async (client) => {
    // Document verrouillé après ses versions, comme à la validation : jamais deux transactions qui s'attendent l'une l'autre
    await client.query('SELECT 1 FROM revisions WHERE document_id = $1 ORDER BY id FOR UPDATE', [id])
    const { rows: [deleted] } = await client.query(`DELETE FROM documents WHERE id = $1 AND status <> 'draft' RETURNING title`, [id])
    if (!deleted) return false
    const { rows: versions } = await client.query('DELETE FROM revisions WHERE document_id = $1 RETURNING id', [id])
    await recordEvent(client, userId, 'document_deleted', id, { title: deleted.title, versions: versions.length })
    return true
  })
}

/** Supprimé dans l'interface et absent depuis : une commande ne doit pas le remettre en service sans qu'on le demande. */
export async function wasDeleted(db: Queryable, id: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM events WHERE target = $1 AND action = 'document_deleted' AND NOT EXISTS (SELECT 1 FROM documents WHERE id = $1) LIMIT 1`, [id])
  return rows.length > 0
}

export const SEARCH_STATUSES = ['draft', 'submitted', 'rejected', 'approved', 'superseded', 'archived'] as const satisfies readonly RevisionStatus[]
export interface SearchFilters { q: string; status?: RevisionStatus; collection?: string }
export interface SearchResult {
  documentId: string
  /** Version à ouvrir ; null si elle appartient à quelqu'un d'autre, ou si le document vient d'une commande. */
  revisionId: string | null
  title: string
  source: string
  collection: string
  status: RevisionStatus
  authorName: string | null
  versionCount: number
  updatedAt: string
}
export const SEARCH_PAGE_SIZE = 25

/** Sans majuscules ni accents : « resume » trouve « Résumé ». */
const FOLDED = (sql: string) => `regexp_replace(normalize(lower(${sql}), NFD), '[\\u0300-\\u036f]', '', 'g')`

/**
 * Une ligne par document publié ou archivé, et une par version qui n'est pas celle publiée.
 * `authorId` nul : les versions de tout le monde.
 */
export async function searchDocuments(
  db: Pool, authorId: string | null, { q, status, collection }: SearchFilters, page: number,
): Promise<{ total: number; items: SearchResult[] }> {
  const { rows } = await db.query(
    `WITH entries AS (
       SELECT d.id AS document_id, r.id AS revision_id, d.title, COALESCE(r.source_name, d.source_ref) AS source, d.collection, d.status,
              NULL AS author, d.updated_at
       FROM documents d LEFT JOIN revisions r
         ON r.document_id = d.id AND r.status = 'approved' AND ($1::uuid IS NULL OR r.created_by = $1)
       WHERE d.status <> 'draft'
       UNION ALL
       SELECT r.document_id, r.id, r.meta->>'title', COALESCE(r.source_name, r.meta->>'source_ref'), r.meta->>'collection', r.status, u.name, r.updated_at
       FROM revisions r JOIN users u ON u.id = r.created_by
       WHERE r.status <> 'approved' AND ($1::uuid IS NULL OR r.created_by = $1)
     )
     SELECT e.*, count(*) OVER ()::int AS total, (SELECT count(*)::int FROM revisions r WHERE r.document_id = e.document_id) AS versions
     FROM entries e
     WHERE ($2::text IS NULL OR e.status = $2)
       AND ($3::text IS NULL OR lower(e.collection) = lower($3))
       AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array(${FOLDED('$4::text')}, ' ')) AS word
                       WHERE strpos(${FOLDED(`e.title || ' ' || e.source`)}, word) = 0)
     ORDER BY e.updated_at DESC, e.document_id, e.revision_id
     LIMIT $5::int OFFSET $6::int`,
    [authorId, status ?? null, collection ?? null, q.trim(), SEARCH_PAGE_SIZE, (page - 1) * SEARCH_PAGE_SIZE])
  return {
    total: rows[0]?.total ?? 0,
    items: rows.map((r) => ({
      documentId: r.document_id, revisionId: r.revision_id, title: r.title, source: r.source, collection: r.collection, status: r.status,
      authorName: r.author, versionCount: r.versions, updatedAt: r.updated_at.toISOString(),
    })),
  }
}
