import type { Pool } from 'pg'
import type { Assistant } from '../assistant.ts'
import { IN_SERVICE_SQL } from '../db/documents.ts'
import { reviewAnswer } from '../generation/guardrails.ts'
import { buildMessage, buildPrompt, chunkLabel } from '../generation/prompt.ts'
import type { Locale } from '../locales.ts'
import { searchScope, type Candidate } from '../search/hybrid.ts'
import { retrieve } from '../search/retrieve.ts'
import type { Services } from '../services/index.ts'

export interface ReferenceQuestion {
  id: string
  locale: Locale
  question: string
  /** Catégorie choisie par le visiteur ; null : toutes. */
  collection: string | null
  /** Un seul suffit : '<document>#<section>', ou '<document>' pour l'ensemble. Vide : question hors sujet. */
  expectedPassages: string[]
  mustContain: string[]
  mustNotContain: string[]
}

/** « search » vérifie seulement la recherche ; « full » fait aussi rédiger les réponses. */
export const MODES = ['search', 'full'] as const
export type Mode = typeof MODES[number]

export const PROBLEMS = [
  'gone',               // aucun passage attendu n'est en service
  'notFound',           // la recherche ne l'a pas trouvé
  'rankedTooLow',       // trouvé, mais d'autres extraits sont passés devant
  'belowThreshold',     // rien n'a été jugé assez pertinent
  'refused',            // l'assistant a dit ne pas savoir
  'missingWords',
  'forbiddenWords',
  'inventedSource',
  'answeredOffTopic',   // une question hors sujet a reçu une réponse
  'error',              // panne : la question n'a pas pu être contrôlée
] as const
export interface Problem { code: typeof PROBLEMS[number]; words: string[] }

export interface Passage { key: string; title: string; heading: string }
export interface Result {
  questionId: string
  locale: Locale
  question: string
  /** Absent des rapports antérieurs au choix de la catégorie. */
  collection?: string | null
  expectedPassages: string[]
  /** Place du passage attendu dans la recherche, à partir de 1. */
  rank: number | null
  provided: Passage[]
  answer: string | null
  problems: Problem[]
}

/** Section numérotée si possible : elle reste valable quand un titre est reformulé. */
export const passageKey = (c: Pick<Candidate, 'documentId' | 'section' | 'headingPath'>) => `${c.documentId}#${c.section ?? c.headingPath}`
/** La même clé, en SQL. */
export const PASSAGE_KEY_SQL = `c.document_id || '#' || COALESCE(c.section, c.heading_path)`

// Le modèle change parfois l'apostrophe ou un espace
const normalize = (text: string) => text.toLowerCase().replace(/[’‘]/g, '\'').replace(/\s+/g, ' ')

export interface Dependencies { db: Pool; services: Services; assistant: Assistant }

export async function evaluateQuestion(
  { db, services, assistant }: Dependencies, q: ReferenceQuestion, mode: Mode, signal?: AbortSignal,
): Promise<Result> {
  const { found, candidates, isRelevant } = await retrieve(db, services, assistant.search, q.question, { collection: q.collection ?? undefined })
  const isExpected = (c: Candidate) => q.expectedPassages.includes(c.documentId) || q.expectedPassages.includes(passageKey(c))
  const inScope = q.expectedPassages.length > 0
  const position = inScope ? found.findIndex(isExpected) : -1
  const problems: Problem[] = []
  const report = (code: Problem['code'], words: string[] = []) => { problems.push({ code, words }) }

  if (inScope && !candidates.some(isExpected)) {
    if (!await isInService(db, q)) report('gone')
    else if (position < 0) report('notFound')
    else report(isRelevant ? 'rankedTooLow' : 'belowThreshold')
  }

  let answer: string | null = null
  if (mode === 'full') {
    const texts = assistant.locales[q.locale]
    answer = ''
    if (isRelevant) {
      const { instructions } = buildPrompt(assistant, q.locale)
      for await (const text of services.writer.write({ instructions, message: buildMessage(q.question, candidates), signal }).text) answer += text
    } else {
      answer = texts.messages.outOfScope
    }
    const said = normalize(answer)
    const contains = (words: string) => said.includes(normalize(words))
    const declined = contains(texts.messages.outOfScope)
    if (inScope && declined) report('refused')
    if (!inScope && !declined) report('answeredOffTopic')
    const missing = q.mustContain.filter((words) => !contains(words))
    if (missing.length && !(inScope && declined)) report('missingWords', missing)
    const forbidden = q.mustNotContain.filter(contains)
    if (forbidden.length) report('forbiddenWords', forbidden)
    const { invalidCitations } = reviewAnswer(answer, candidates.map((_, i) => chunkLabel(i)), texts)
    if (invalidCitations.length) report('inventedSource', invalidCitations)
  }

  return {
    ...describe(q), rank: position < 0 ? null : position + 1, answer, problems,
    provided: [...new Map(candidates.map((c) => [passageKey(c), { key: passageKey(c), title: c.metadata.title, heading: c.headingPath }])).values()],
  }
}

/** Résultat d'une question que la panne d'un service a empêché de contrôler. */
export const failedResult = (q: ReferenceQuestion): Result =>
  ({ ...describe(q), rank: null, answer: null, provided: [], problems: [{ code: 'error', words: [] }] })

const describe = (q: ReferenceQuestion) =>
  ({ questionId: q.id, locale: q.locale, question: q.question, collection: q.collection, expectedPassages: q.expectedPassages })

/** Un document archivé, périmé ou passé dans une autre catégorie explique l'échec mieux que « introuvable ». */
async function isInService(db: Pool, { expectedPassages, collection }: ReferenceQuestion): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT 1 FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE ${IN_SERVICE_SQL} AND (c.document_id = ANY($1) OR ${PASSAGE_KEY_SQL} = ANY($1))
       AND ($2::text IS NULL OR lower(d.collection) = lower($2))
     LIMIT 1`, [expectedPassages, searchScope(collection)])
  return rows.length > 0
}
