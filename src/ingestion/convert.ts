import { extname } from 'node:path'
import { checkStructure, compareQuantities, type Alert } from './checks.ts'
import { draftMetadata, type CorpusDocument } from './document.ts'
import { EmptyFile } from './errors.ts'
import { htmlToMarkdown } from './html.ts'

export interface Conversion {
  markdown: string
  sourceText: string          // sert à comparer les valeurs avant validation
  title?: string
}

// Ajouter un format = ajouter une ligne ici ; chaque bibliothèque n'est chargée que si elle sert
const CONVERTERS: Record<string, (file: Buffer) => Conversion | Promise<Conversion>> = {
  '.docx': async (file) => (await import('./office.ts')).wordToMarkdown(file),
  '.xlsx': async (file) => (await import('./office.ts')).excelToMarkdown(file),
  '.xls': async (file) => (await import('./office.ts')).excelToMarkdown(file),
  '.pdf': async (file) => (await import('./pdf.ts')).pdfToMarkdown(file),
  '.html': (file) => htmlToMarkdown(file.toString('utf8')),
  '.md': async (file) => (await import('./markdown.ts')).normalizeMarkdown(file),
}
export const FORMATS = Object.keys(CONVERTERS)

const extension = (name: string) => extname(name).toLowerCase()
export const isSupported = (name: string) => extension(name) in CONVERTERS

export type Draft = CorpusDocument & { sourceText: string; alerts: Alert[] }

/** Convertit un fichier en document du corpus, en brouillon, avec les points à vérifier. */
export async function convertFile(file: Buffer, name: string): Promise<Draft> {
  const convert = CONVERTERS[extension(name)]
  if (!convert) throw new Error(`Unsupported format: ${name}`)

  return toDraft(await convert(file), { name, type: extension(name).slice(1) })
}

/** Même résultat pour une page dont on a le lien, gardé comme adresse publique. */
export function convertPage(html: string, address: string): Draft {
  const { hostname, pathname } = new URL(address)
  const name = pathname === '/' ? hostname : decodePath(pathname).replace(/\.(x?html?|php|aspx?)$/i, '')
  return toDraft(htmlToMarkdown(html, address), { name: `${name}.html`, type: 'html', url: address })
}

function decodePath(path: string): string {
  try { return decodeURIComponent(path) } catch { return path }
}

function toDraft(converted: Conversion, source: { name: string; type: string; url?: string }): Draft {
  // PostgreSQL refuse le caractère nul, que certains PDF contiennent
  const [markdown, sourceText] = [converted.markdown, converted.sourceText].map((t) => t.replaceAll('\0', '').trim()) as [string, string]
  if (!markdown) throw new EmptyFile()
  return {
    meta: draftMetadata({ ...source, title: converted.title }),
    markdown,
    sourceText,
    alerts: [...compareQuantities(sourceText, markdown), ...checkStructure(markdown)],
  }
}
