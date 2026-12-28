import { extractText, getDocumentProxy } from 'unpdf'
import type { Conversion } from './convert.ts'
import { ScannedPdf } from './errors.ts'

export async function pdfToMarkdown(file: Buffer): Promise<Conversion> {
  const pdf = await getDocumentProxy(new Uint8Array(file))
  const { text } = await extractText(pdf, { mergePages: false })
  if (!text.some((page) => page.trim())) throw new ScannedPdf()
  const sourceText = removeHeadersAndFooters(text).join('\n')
  return { markdown: rebuildHeadings(sourceText), sourceText }
}

/** Supprime les en-têtes et pieds de page répétés sur au moins 60 % des pages. */
export function removeHeadersAndFooters(pages: string[]): string[] {
  if (pages.length < 3) return pages            // trop peu de pages pour parler de répétition
  const normalize = (l: string) => l.trim().replace(/\d+/g, 'N')      // « Page 12 sur 24 » → « Page N sur N »
  const counts = new Map<string, number>()

  for (const page of pages) {
    const lines = page.split('\n').map(normalize).filter((l) => l.length > 5)
    for (const l of new Set([...lines.slice(0, 3), ...lines.slice(-3)])) counts.set(l, (counts.get(l) ?? 0) + 1)
  }
  return pages.map((page) => page.split('\n')
    .filter((l) => (counts.get(normalize(l)) ?? 0) < pages.length * 0.6)
    .join('\n'))
}

/** Un PDF n'a pas de titres : on les devine à leur numérotation ou à leur casse. */
export function rebuildHeadings(text: string): string {
  return text.split('\n').map((line) => {
    const l = line.trim()
    if (/^\d+\.\d+\.\d+\.?\s+[A-ZÀ-Ü]/.test(l)) return `\n#### ${l}\n`
    if (/^\d+\.\d+\.?\s+[A-ZÀ-Ü]/.test(l)) return `\n### ${l}\n`
    if (/^(article|chapitre|chapter|section|partie|part|titre|annexe|appendix)\s+(\d+|[ivx]+)\b/i.test(l) && l.length < 100) return `\n## ${l}\n`
    // ligne courte entièrement en majuscules
    if (l.length < 70 && l === l.toUpperCase() && /[A-ZÀ-Ü]{4}/.test(l)) return `\n## ${l}\n`
    return line
  }).join('\n').replace(/\n{3,}/g, '\n\n').trim()
}
