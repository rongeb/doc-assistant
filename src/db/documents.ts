import type { Pool } from 'pg'

/** Document `d` qui sert aux réponses aujourd'hui. */
export const IN_SERVICE_SQL = `d.status = 'approved'
  AND (d.effective_date IS NULL OR d.effective_date <= current_date)
  AND (d.expiry_date IS NULL OR d.expiry_date >= current_date)`

/** Thèmes des documents en service, dans leur écriture la plus courante : « java » et « Java » n'en font qu'un. */
export async function listCollections(db: Pool): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT mode() WITHIN GROUP (ORDER BY d.collection) AS name FROM documents d
     WHERE ${IN_SERVICE_SQL} GROUP BY lower(d.collection) ORDER BY lower(d.collection)`)
  return rows.map((r) => r.name)
}
