import type { LocaleTexts } from '../assistant.ts'

export interface Review { alerts: string[]; invalidCitations: string[] }

/** Vérifie la réponse une fois complète. Seules les citations inventées la font remplacer. */
export function reviewAnswer(answer: string, providedIds: string[], texts: LocaleTexts): Review {
  const alerts = texts.forbiddenPatterns
    .filter((pattern) => new RegExp(pattern, 'i').test(answer))
    .map((pattern) => `Forbidden wording: ${pattern}`)

  const cited = [...new Set([...answer.matchAll(/\[ref:\s*([^\]\s]+)\s*\]/g)].map((m) => m[1]!))]
  const invalidCitations = cited.filter((c) => !providedIds.includes(c))
  if (invalidCitations.length) alerts.push(`Invented citations: ${invalidCitations.join(', ')}`)

  if (cited.length === 0 && !answer.includes(texts.messages.outOfScope)) alerts.push('Answer without citation')
  if (texts.disclaimer && !answer.includes(texts.disclaimer)) alerts.push('Missing disclaimer')

  return { alerts, invalidCitations }
}
