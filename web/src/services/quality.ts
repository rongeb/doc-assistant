import type { Locale } from '../i18n.ts'
import en from '../locales/en.json'
import { call, json } from './http.ts'

/** « search » vérifie seulement la recherche ; « full » fait aussi rédiger les réponses. */
export type Mode = 'search' | 'full'
export interface QuestionFields {
  locale: Locale
  question: string
  /** Thème choisi ; null : tous. */
  collection: string | null
  /** Un seul suffit ; vide : question hors sujet. */
  expectedPassages: string[]
  mustContain: string[]
  mustNotContain: string[]
}
export interface ReferenceQuestion extends QuestionFields { id: string }
export interface VisitorQuestion { question: string; locale: Locale; collection: string | null; badlyRated: boolean }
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
export const fetchVisitorQuestions = async (): Promise<VisitorQuestion[]> => (await call('/api/quality/visitor-questions')).json()
export const saveQuestion = async (fields: QuestionFields, id?: string) => {
  await call(`/api/quality/questions${id ? `/${id}` : ''}`, json(fields, id ? 'PUT' : 'POST'))
}
export const deleteQuestion = async (id: string) => { await call(`/api/quality/questions/${id}`, { method: 'DELETE' }) }

export const fetchChecks = async (): Promise<CheckSummary[]> => (await call('/api/quality/checks')).json()
export const fetchCheck = async (id: string): Promise<Check> => (await call(`/api/quality/checks/${id}`)).json()
export const startCheck = async (mode: Mode): Promise<string> => (await (await call('/api/quality/checks', json({ mode }))).json()).id
export const stopCheck = async (id: string) => { await call(`/api/quality/checks/${id}/stop`, { method: 'POST' }) }
