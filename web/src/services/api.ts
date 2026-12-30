import type { Locale } from '../i18n.ts'
import { call, json } from './http.ts'

export interface AssistantInfo {
  name: string
  description: string
  suggestions: string[]
  contact?: { label: string; url: string }
  /** Jours de conservation des questions ; 0 : sans limite. */
  retentionDays: number
}
export interface Source { id: string; title: string; document: string; url: string | null }
export type Rating = 1 | -1

export async function fetchInfo(locale: Locale): Promise<AssistantInfo> {
  return (await call(`/api/info?locale=${locale}`)).json()
}

export const fetchCollections = async (): Promise<string[]> => (await call('/api/collections')).json()

export async function sendQuestion(
  { signal, collection, ...question }: { question: string; collection: string | null; locale: Locale; sessionId: string; signal: AbortSignal },
) {
  const res = await call('/api/questions', { ...json({ ...question, ...(collection !== null && { filters: { collection } }) }), signal })
  return res.body!
}

export async function sendFeedback(exchangeId: string, value: Rating): Promise<void> {
  await call('/api/feedback', json({ exchangeId, value }))
}
