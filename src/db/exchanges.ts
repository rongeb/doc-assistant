import type { Pool } from 'pg'

export interface Exchange {
  id: string
  sessionId?: string
  locale: string
  question: string
  /** Catégorie choisie par le visiteur ; null : toutes. */
  collection: string | null
  chunkIds: string[]
  scores: unknown[]
  alerts: string[]
  answer: string
  promptVersion: string
  llmModel: string
  embeddingModel: string
  tokensIn?: number
  tokensOut?: number
  latencyMs: number
}

export async function recordExchange(db: Pool, e: Exchange): Promise<void> {
  await db.query(
    `INSERT INTO exchanges (id, session_id, locale, question, chunk_ids, scores, alerts, answer, prompt_version,
                           llm_model, embedding_model, tokens_in, tokens_out, latency_ms, collection)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [e.id, e.sessionId ?? null, e.locale, e.question, e.chunkIds, JSON.stringify(e.scores), e.alerts, e.answer,
      e.promptVersion, e.llmModel, e.embeddingModel, e.tokensIn ?? null, e.tokensOut ?? null, e.latencyMs, e.collection],
  )
}

/** Renvoie false si l'échange n'existe pas. */
export async function rateExchange(db: Pool, id: string, rating: 1 | -1, comment?: string): Promise<boolean> {
  const { rows } = await db.query(
    'UPDATE exchanges SET rating = $1, rating_comment = $2 WHERE id = $3 RETURNING id',
    [rating, comment ?? null, id],
  )
  return rows.length > 0
}

/** Renvoie le nombre d'échanges supprimés. */
export async function deleteOldExchanges(db: Pool, days: number): Promise<number> {
  const { rows: [deleted] } = await db.query(
    `WITH old AS (DELETE FROM exchanges WHERE created_at < now() - make_interval(days => $1::int) RETURNING 1)
     SELECT count(*)::int AS count FROM old`, [days])
  return deleted.count
}
