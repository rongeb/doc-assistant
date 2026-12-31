import type { Pool, PoolClient } from 'pg'
import { DEFAULT_COLLECTION } from '../ingestion/document.ts'
import { recordEvent } from './events.ts'
import { transaction, type Queryable } from './transaction.ts'

export interface Collection {
  id: string
  name: string
  /** Rangement de départ : ni renommé, ni supprimé. */
  isDefault: boolean
  /** Documents publiés ou archivés. */
  documentCount: number
}

/** Noms affichés de la catégorie de départ, et son ancien nom, que schema.sql lui rattache à chaque passage. */
const RESERVED = new Set(['général', 'general', 'uncategorized'])
const isTaken = (name: string) => RESERVED.has(name.toLowerCase())
const isUniqueViolation = (error: unknown) => (error as { code?: string }).code === '23505'

export async function listCollections(db: Pool): Promise<Collection[]> {
  const { rows } = await db.query(
    `SELECT c.id, c.name, count(d.id)::int AS documents
     FROM collections c LEFT JOIN documents d ON lower(d.collection) = lower(c.name) AND d.status <> 'draft'
     GROUP BY c.id ORDER BY c.name <> $1, lower(c.name)`, [DEFAULT_COLLECTION])
  return rows.map((r) => ({ id: r.id, name: r.name, isDefault: r.name === DEFAULT_COLLECTION, documentCount: r.documents }))
}

/**
 * Nom exact d'une catégorie, sans tenir compte des majuscules ; null si elle n'existe pas.
 * Dans une transaction, elle ne peut plus être renommée ni supprimée avant la fin.
 */
export async function resolveCollection(db: Queryable, name: string): Promise<string | null> {
  const { rows: [found] } = await db.query('SELECT name FROM collections WHERE lower(name) = lower($1) FOR SHARE', [name.trim()])
  return found?.name ?? null
}

/** Null si le nom est déjà pris, majuscules comprises. */
export async function createCollection(db: Pool, userId: string, name: string): Promise<string | null> {
  if (isTaken(name)) return null
  return transaction(db, async (client) => {
    const { rows: [created] } = await client.query('INSERT INTO collections (name) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id', [name])
    if (!created) return null
    await recordEvent(client, userId, 'collection_created', created.id, { name })
    return created.id
  })
}

export async function renameCollection(db: Pool, userId: string, id: string, name: string): Promise<'done' | 'unknown' | 'taken'> {
  if (isTaken(name)) return 'taken'
  try {
    return await transaction(db, async (client) => {
      const from = await lockCollection(client, id)
      if (from === null) return 'unknown'
      await client.query('UPDATE collections SET name = $2 WHERE id = $1', [id, name])
      await moveContent(client, from, name)
      await recordEvent(client, userId, 'collection_renamed', id, { from, to: name })
      return 'done'
    })
  } catch (error) {
    if (isUniqueViolation(error)) return 'taken'
    throw error
  }
}

/** Range d'abord le contenu dans une autre catégorie. Faux si l'une des deux n'existe pas ou ne convient pas. */
export async function deleteCollection(db: Pool, userId: string, id: string, moveTo: string): Promise<boolean> {
  if (id === moveTo) return false
  return transaction(db, async (client) => {
    const from = await lockCollection(client, id)
    const { rows: [target] } = await client.query('SELECT name FROM collections WHERE id = $1 FOR SHARE', [moveTo])
    if (from === null || !target) return false
    await moveContent(client, from, target.name)
    await client.query('DELETE FROM collections WHERE id = $1', [id])
    await recordEvent(client, userId, 'collection_deleted', id, { name: from, movedTo: target.name })
    return true
  })
}

/** Attend les enregistrements en cours qui s'en servent. Null si elle n'existe pas, ou si c'est celle de départ. */
async function lockCollection(client: PoolClient, id: string): Promise<string | null> {
  const { rows: [found] } = await client.query('SELECT name FROM collections WHERE id = $1 AND name <> $2 FOR UPDATE', [id, DEFAULT_COLLECTION])
  return found?.name ?? null
}

/** La catégorie ne figure pas dans le texte vectorisé : rien à réindexer. */
async function moveContent(client: PoolClient, from: string, to: string): Promise<void> {
  // Versions avant documents, comme à la validation : jamais deux transactions qui s'attendent l'une l'autre
  await client.query(
    `UPDATE revisions SET meta = jsonb_set(meta, '{collection}', to_jsonb($2::text)),
            lock_version = lock_version + CASE WHEN status IN ('draft', 'rejected', 'submitted') THEN 1 ELSE 0 END
     WHERE lower(meta->>'collection') = lower($1)`, [from, to])
  await client.query(
    `UPDATE documents SET collection = $2::text, meta = CASE WHEN meta ? 'collection' THEN jsonb_set(meta, '{collection}', to_jsonb($2::text)) ELSE meta END
     WHERE lower(collection) = lower($1)`, [from, to])
  // Une question posée dans « general » l'est partout : NULL
  const scope = to === DEFAULT_COLLECTION ? null : to
  await client.query('UPDATE reference_questions SET collection = $2 WHERE lower(collection) = lower($1)', [from, scope])
  await client.query('UPDATE exchanges SET collection = $2 WHERE lower(collection) = lower($1)', [from, scope])
}
