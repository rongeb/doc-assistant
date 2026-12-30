import type { Pool } from 'pg'
import type { Locale } from '../locales.ts'
import type { Queryable } from './transaction.ts'
import { PASSAGE_KEY_SQL, type Mode, type Passage, type ReferenceQuestion, type Result } from '../quality/evaluate.ts'

export const RUN_STATUSES = ['running', 'done', 'stopped', 'failed'] as const
export type RunStatus = typeof RUN_STATUSES[number]
export interface RunSummary {
  id: string; mode: Mode; status: RunStatus; total: number; checked: number; passed: number
  startedAt: string; startedBy: string | null
}
export interface Run extends RunSummary {
  results: Result[]
  /** Par rapport au contrôle terminé précédent, de même nature, et aux seules questions inchangées ; null s'il n'y en a pas. */
  comparison: { broken: string[]; fixed: string[] } | null
}
export type QuestionFields = Omit<ReferenceQuestion, 'id'>

const KEPT_RUNS = 50

const toQuestion = (r: Record<string, any>): ReferenceQuestion => ({
  id: r.id, locale: r.locale, question: r.question, collection: r.collection, expectedPassages: r.expected_passages,
  mustContain: r.must_contain, mustNotContain: r.must_not_contain,
})
const values = (q: QuestionFields) => [q.locale, q.question, q.expectedPassages, q.mustContain, q.mustNotContain, q.collection]

export async function listQuestions(db: Pool): Promise<ReferenceQuestion[]> {
  const { rows } = await db.query('SELECT * FROM reference_questions ORDER BY created_at, id')
  return rows.map(toQuestion)
}

/** Null une fois `limit` atteint. */
export async function createQuestion(db: Pool, q: QuestionFields, limit: number): Promise<string | null> {
  const { rows: [created] } = await db.query(
    `INSERT INTO reference_questions (locale, question, expected_passages, must_contain, must_not_contain, collection)
     SELECT $1, $2, $3::text[], $4::text[], $5::text[], $6 WHERE (SELECT count(*) FROM reference_questions) < $7::int RETURNING id`,
    [...values(q), limit])
  return created?.id ?? null
}

export async function updateQuestion(db: Pool, id: string, q: QuestionFields): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE reference_questions SET locale = $1, question = $2, expected_passages = $3, must_contain = $4, must_not_contain = $5, collection = $6
     WHERE id = $7 RETURNING id`, [...values(q), id])
  return rows.length > 0
}

export async function deleteQuestion(db: Pool, id: string): Promise<boolean> {
  const { rows } = await db.query('DELETE FROM reference_questions WHERE id = $1 RETURNING id', [id])
  return rows.length > 0
}

/** Passages en service que l'on peut attendre, dans l'ordre des documents. */
export async function listPassages(db: Pool): Promise<(Passage & { documentId: string; collection: string })[]> {
  const { rows } = await db.query(
    `SELECT ${PASSAGE_KEY_SQL} AS key, c.document_id, d.title, d.collection, (array_agg(c.heading_path ORDER BY c.position))[1] AS heading
     FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE d.status = 'approved'
     GROUP BY 1, 2, 3, 4 ORDER BY d.title, c.document_id, min(c.position)`)
  return rows.map((r) => ({ key: r.key, documentId: r.document_id, title: r.title, heading: r.heading, collection: r.collection }))
}

export const RATINGS = ['good', 'bad'] as const
export interface VisitorQuestionFilters { rating?: typeof RATINGS[number]; from?: string; before?: string; limit: number }
export interface VisitorQuestion {
  question: string
  locale: Locale
  collection: string | null
  goodRatings: number
  badRatings: number
  /** Dernière fois qu'elle a été posée. */
  askedAt: string
}

/** Vraies questions des visiteurs, les plus récentes d'abord, sans doublon ni celles déjà suivies. */
export async function listVisitorQuestions(
  db: Pool, { rating, from, before, limit }: VisitorQuestionFilters,
): Promise<{ items: VisitorQuestion[]; hasMore: boolean }> {
  const { rows } = await db.query(
    `SELECT min(e.question) AS question, e.locale, min(e.collection) AS collection, max(e.created_at) AS asked_at,
            count(*) FILTER (WHERE e.rating = 1)::int AS good, count(*) FILTER (WHERE e.rating = -1)::int AS bad
     FROM exchanges e
     WHERE ($2::timestamptz IS NULL OR e.created_at >= $2) AND ($3::timestamptz IS NULL OR e.created_at < $3)
       AND NOT EXISTS (SELECT 1 FROM reference_questions r WHERE lower(r.question) = lower(e.question)
                         AND lower(r.collection) IS NOT DISTINCT FROM lower(e.collection))
     GROUP BY lower(e.question), e.locale, lower(e.collection)
     HAVING $4::int IS NULL OR bool_or(e.rating = $4)
     ORDER BY asked_at DESC, question
     LIMIT $1::int`, [limit + 1, from ?? null, before ?? null, rating ? { good: 1, bad: -1 }[rating] : null])
  return {
    // Une ligne de trop suffit à savoir s'il en reste
    hasMore: rows.length > limit,
    items: rows.slice(0, limit).map((r) => ({
      question: r.question, locale: r.locale, collection: r.collection, goodRatings: r.good, badRatings: r.bad, askedAt: r.asked_at.toISOString(),
    })),
  }
}

/** Sans nouvelle depuis 3 minutes : le serveur qui menait ce contrôle s'est arrêté brutalement. */
export async function closeStaleRuns(db: Pool): Promise<void> {
  await db.query(`UPDATE quality_runs SET status = 'stopped' WHERE status = 'running' AND updated_at < now() - interval '3 minutes'`)
}

/** Null si un contrôle est déjà en cours. Seuls les derniers rapports sont conservés. */
export async function createRun(db: Queryable, mode: Mode, total: number, userId: string): Promise<string | null> {
  const { rows: [created] } = await db.query(
    'INSERT INTO quality_runs (mode, total, started_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING id', [mode, total, userId])
  if (!created) return null
  await db.query('DELETE FROM quality_runs WHERE id IN (SELECT id FROM quality_runs ORDER BY started_at DESC, id OFFSET $1::int)', [KEPT_RUNS])
  return created.id
}

/** Faux si le contrôle a été arrêté entre-temps. */
export async function addResult(db: Pool, id: string, result: Result): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE quality_runs SET results = results || jsonb_build_array($2::jsonb), updated_at = now()
     WHERE id = $1 AND status = 'running' RETURNING id`, [id, JSON.stringify(result)])
  return rows.length > 0
}

/** Faux s'il n'était plus en cours. */
export async function finishRun(db: Pool, id: string, status: Exclude<RunStatus, 'running'>): Promise<boolean> {
  const { rows } = await db.query(
    `UPDATE quality_runs SET status = $2, updated_at = now() WHERE id = $1 AND status = 'running' RETURNING id`, [id, status])
  return rows.length > 0
}

const SUMMARY = `r.id, r.mode, r.status, r.total, r.started_at, u.name AS started_by, jsonb_array_length(r.results) AS checked,
  (SELECT count(*)::int FROM jsonb_array_elements(r.results) x WHERE x->'problems' = '[]'::jsonb) AS passed`
const toSummary = (r: Record<string, any>): RunSummary => ({
  id: r.id, mode: r.mode, status: r.status, total: r.total, checked: r.checked, passed: r.passed,
  startedAt: r.started_at.toISOString(), startedBy: r.started_by,
})

export async function listRuns(db: Pool): Promise<RunSummary[]> {
  const { rows } = await db.query(
    `SELECT ${SUMMARY} FROM quality_runs r LEFT JOIN users u ON u.id = r.started_by ORDER BY r.started_at DESC, r.id`)
  return rows.map(toSummary)
}

export async function findRun(db: Pool, id: string): Promise<Run | null> {
  const { rows: [row] } = await db.query(
    `SELECT ${SUMMARY}, r.results,
            (SELECT p.results FROM quality_runs p
             WHERE p.mode = r.mode AND p.status = 'done' AND p.started_at < r.started_at ORDER BY p.started_at DESC LIMIT 1) AS previous
     FROM quality_runs r LEFT JOIN users u ON u.id = r.started_by WHERE r.id = $1`, [id])
  return row ? { ...toSummary(row), results: row.results, comparison: row.previous && compare(row.previous, row.results) } : null
}

/** Une panne ne dit rien de la qualité : ces questions ne sont pas comparées. */
function compare(previous: Result[], current: Result[]): Run['comparison'] {
  const identity = (r: Result) => JSON.stringify([r.questionId, r.locale, r.question, r.collection ?? null, r.expectedPassages])
  const known = new Map(previous.map((r) => [identity(r), r]))
  const comparison = { broken: [] as string[], fixed: [] as string[] }
  for (const result of current) {
    const before = known.get(identity(result))
    if (!before || [before, result].some((r) => r.problems.some((p) => p.code === 'error'))) continue
    if (!before.problems.length && result.problems.length) comparison.broken.push(result.questionId)
    if (before.problems.length && !result.problems.length) comparison.fixed.push(result.questionId)
  }
  return comparison
}
