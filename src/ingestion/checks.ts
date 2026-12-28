export type AlertCode = 'quantityMismatch' | 'noHeading' | 'longBlock' | 'columnMismatch'

/** `message` sert aux scripts et à `accepted_alerts` ; l'interface traduit `code` et `params`. */
export interface Alert { code: AlertCode; params: Record<string, string | number>; message: string }

const alert = (code: AlertCode, params: Alert['params'], message: string): Alert => ({ code, params, message })

const QUANTITY = /(?<![\d.,])(\d{1,3}(?:[ .\u00a0\u202f]\d{3})+|\d+)(,\d+)?\)?[ \u00a0\u202f]*(€|euros?\b|%|jours?\b|mois\b|ans?\b|heures?\b|days?\b|months?\b|years?\b|hours?\b|minutes?\b|kg\b|km\b)/gi

function extractQuantities(text: string): Map<string, number> {
  const quantities = new Map<string, number>()
  for (const [, integer, decimals = '', unit] of text.matchAll(QUANTITY)) {
    const u = unit!.toLowerCase().replace(/^euros?$/, '€').replace(/^(jour|an|heure|day|month|year|hour|minute)s$/, '$1')
    const key = `${integer!.replace(/\D/g, '')}${decimals} ${u}`
    quantities.set(key, (quantities.get(key) ?? 0) + 1)
  }
  return quantities
}

/** Montants, durées et quantités perdus, ajoutés ou modifiés par la conversion. */
export function compareQuantities(sourceText: string, markdownText: string): Alert[] {
  const a = extractQuantities(sourceText)
  const b = extractQuantities(markdownText)
  return [...new Set([...a.keys(), ...b.keys()])]
    .filter((quantity) => a.get(quantity) !== b.get(quantity))
    .map((quantity) => {
      const source = a.get(quantity) ?? 0
      const markdown = b.get(quantity) ?? 0
      return alert('quantityMismatch', { quantity, source, markdown }, `${quantity}: ${source} time(s) in the source, ${markdown} in the Markdown`)
    })
}

export function checkStructure(markdown: string, maxLength = 3200): Alert[] {
  const alerts: Alert[] = []
  if (!/^#{2,4}\s/m.test(markdown)) alerts.push(alert('noHeading', {}, 'No heading from ## to ####'))

  for (const block of markdown.split(/\n\s*\n/)) {
    // les tableaux sont exclus : le découpage les coupe par lignes
    const text = block.split('\n').filter((l) => !l.trim().startsWith('|')).join('\n')
    if (text.length > maxLength) {
      const excerpt = text.slice(0, 60)
      alerts.push(alert('longBlock', { length: text.length, excerpt }, `Block too long (${text.length} characters): ${excerpt}`))
    }
  }

  let expected = 0
  for (const [i, text] of markdown.split('\n').entries()) {
    const row = text.trim()
    if (!row.startsWith('|')) { expected = 0; continue }
    const actual = row.replace(/\\\|/g, '').replace(/^\||\|$/g, '').split('|').length
    if (expected && actual !== expected) {
      alerts.push(alert('columnMismatch', { line: i + 1, actual, expected }, `Line ${i + 1}: ${actual} columns instead of ${expected}`))
    }
    expected ||= actual
  }
  return alerts
}

/** Un document ne peut être validé que si chaque alerte est corrigée ou acceptée explicitement. */
export function canApprove(alerts: Alert[], accepted: string[]): boolean {
  return alerts.every((a) => accepted.includes(a.message))
}
