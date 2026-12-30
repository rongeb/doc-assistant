import type { Locale } from '../i18n.ts'
import en from '../locales/en.json'
import { call, json } from './http.ts'

/** « search » vérifie seulement la recherche ; « full » fait aussi rédiger les réponses. */
export type Mode = 'search' | 'full'
export interface QuestionFields {
  locale: Locale
  question: string
  /** Catégorie choisie ; null : toutes. */
  collection: string | null
  /** Un seul suffit ; vide : question hors sujet. */
  expectedPassages: string[]
  mustContain: string[]
  mustNotContain: string[]
}
export interface ReferenceQuestion extends QuestionFields { id: string }
export interface VisitorQuestion {
  question: string
  locale: Locale
  collection: string | null
  goodRatings: number
  badRatings: number
  askedAt: string
}
export const RATINGS = ['good', 'bad'] as const
/** Jours au format AAAA-MM-JJ, tous deux compris ; vide : sans limite. */
export interface VisitorQuestionFilters { rating: typeof RATINGS[number] | null; from: string; to: string }
export interface Passage { key: string; title: string; heading: string }
export interface PublishedPassage extends Passage { documentId: string; collection: string }

export type ProblemCode = keyof typeof en.quality.problems
export interface Result {
  questionId: string
  locale: Locale
  question: string
  /** Absent des anciens rapports. */
  collection?: string | null
  expectedPassages: string[]
  rank: number | null
  provided: Passage[]
  answer: string | null
  problems: { code: ProblemCode; words: string[] }[]
}
export interface CheckSummary {
  id: string
  mode: Mode
  status: keyof typeof en.quality.status
  total: number
  checked: number
  passed: number
  startedAt: string
  startedBy: string | null
}
export interface Check extends CheckSummary {
  results: Result[]
  comparison: { broken: string[]; fixed: string[] } | null
}

export const fetchQuestions = async (): Promise<ReferenceQuestion[]> => (await call('/api/quality/questions')).json()
export const fetchPassages = async (): Promise<PublishedPassage[]> => (await call('/api/quality/passages')).json()

/** Début du jour, dans le fuseau horaire de la personne. */
function startOfDay(day: string, offset = 0): string {
  const date = new Date(`${day}T00:00`)
  date.setDate(date.getDate() + offset)
  return date.toISOString()
}
export async function fetchVisitorQuestions(
  { rating, from, to }: VisitorQuestionFilters, limit: number, signal: AbortSignal,
): Promise<{ items: VisitorQuestion[]; hasMore: boolean }> {
  const query = new URLSearchParams({
    limit: String(limit),
    ...(rating && { rating }), ...(from && { from: startOfDay(from) }), ...(to && { before: startOfDay(to, 1) }),
  })
  return (await call(`/api/quality/visitor-questions?${query}`, { signal })).json()
}

export const saveQuestion = async (fields: QuestionFields, id?: string) => {
  await call(`/api/quality/questions${id ? `/${id}` : ''}`, json(fields, id ? 'PUT' : 'POST'))
}
export const deleteQuestion = async (id: string) => { await call(`/api/quality/questions/${id}`, { method: 'DELETE' }) }

export const fetchChecks = async (): Promise<CheckSummary[]> => (await call('/api/quality/checks')).json()
export const fetchCheck = async (id: string): Promise<Check> => (await call(`/api/quality/checks/${id}`)).json()
export const startCheck = async (mode: Mode): Promise<string> => (await (await call('/api/quality/checks', json({ mode }))).json()).id
export const stopCheck = async (id: string) => { await call(`/api/quality/checks/${id}/stop`, { method: 'POST' }) }
