import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters'
import { Tiktoken } from 'js-tiktoken/lite'
import o200kBase from 'js-tiktoken/ranks/o200k_base'

// Environ 150 Mo : chargé au premier découpage, donc jamais par le serveur, qui découpe dans un worker
let encoder: Tiktoken | undefined
// Approximation selon le modèle, mais stable d'une exécution à l'autre
const count = (s: string) => (encoder ??= new Tiktoken(o200kBase)).encode(s, [], []).length

/** Compter une longue suite sans espace (ou d'espaces) prend un temps démesuré : on la compte par tranches. */
function countTokens(s: string): number {
  if (!/\S{500}|\s{500}/.test(s)) return count(s)
  let total = 0
  for (let i = 0; i < s.length; i += 25) total += count(s.slice(i, i + 25))
  return total
}

const TARGET_SIZE = 550       // tokens
const MAX_SIZE = 800        // au-delà on découpe
const MIN_SIZE = 80         // une fin de section plus courte rejoint le morceau précédent
const OVERLAP = 80          // tokens repris du morceau précédent

// LangChain ne sert qu'à couper un texte trop long (paragraphes, puis lignes, puis mots)
const splitter = new RecursiveCharacterTextSplitter({
  chunkSize: TARGET_SIZE,
  chunkOverlap: OVERLAP,
  lengthFunction: countTokens,
})

export interface Chunk {
  position: number
  headingPath: string
  section: string | null
  content: string            // texte affiché et envoyé au LLM
  indexedContent: string      // texte vectorisé
  tokenCount: number
}

export interface ChunkedMeta { title: string; doc_version?: string | null; synonyms?: string[] }

interface Section { path: string[]; body: string }

/** Découpe le Markdown en sections d'après les titres ##, ### et ####. */
function splitByHeadings(markdown: string): Section[] {
  const sections: Section[] = []
  let stack: string[] = []
  let buffer: string[] = []

  const flush = () => {
    const body = buffer.join('\n').trim()
    if (body) sections.push({ path: stack.filter(Boolean), body })
    buffer = []
  }

  for (const line of markdown.split('\n')) {
    const m = /^(#{2,4})\s+(.*)$/.exec(line)
    if (m) {
      flush()
      const level = m[1]!.length - 2
      stack = stack.slice(0, level)
      stack[level] = m[2]!.trim()
    } else {
      buffer.push(line)
    }
  }
  flush()
  return sections
}

function separateTables(body: string): { table: boolean; text: string }[] {
  const segments: { table: boolean; lines: string[] }[] = []
  for (const line of body.split('\n')) {
    const table = /^\s*\|/.test(line)
    const last = segments.at(-1)
    if (last?.table === table) last.lines.push(line)
    else segments.push({ table, lines: [line] })
  }
  return segments
    .map((s) => ({ table: s.table, text: s.lines.join('\n').trim() }))
    .filter((s) => s.text)
}

/** Un grand tableau est découpé par lignes, l'en-tête étant répété dans chaque morceau. */
function splitTable(table: string): string[] {
  if (countTokens(table) <= MAX_SIZE) return [table]

  const [headerRow, separator, ...lines] = table.split('\n')
  const start = `${headerRow}\n${separator}`
  const pieces: string[] = []
  let current = start
  for (const line of lines) {
    if (current !== start && countTokens(`${current}\n${line}`) > TARGET_SIZE) {
      pieces.push(current)
      current = start
    }
    current += `\n${line}`
  }
  if (current !== start) pieces.push(current)
  return pieces
}

/** LangChain couperait une très longue suite sans espace caractère par caractère, en plusieurs minutes. */
async function splitText(text: string): Promise<string[]> {
  const pieces: string[] = []
  for (const part of text.replace(/\s{500,}/g, '\n\n').split(/(\S{2000,})/)) {
    if (/^\S{2000}/.test(part)) for (let i = 0; i < part.length; i += 500) pieces.push(part.slice(i, i + 500))
    else pieces.push(...await splitter.splitText(part))
  }
  return pieces
}

/** Découpe un corps trop long, puis regroupe les petits morceaux voisins. */
async function splitBody(body: string): Promise<string[]> {
  if (countTokens(body) <= MAX_SIZE) return [body]

  const blocks: string[] = []
  for (const s of separateTables(body)) {
    blocks.push(...(s.table ? splitTable(s.text) : await splitText(s.text)))
  }

  const pieces: string[] = []
  for (const block of blocks) {
    const previous = pieces.at(-1)
    const merged = `${previous}\n\n${block}`
    if (previous !== undefined && countTokens(merged) <= (countTokens(block) < MIN_SIZE ? MAX_SIZE : TARGET_SIZE)) {
      pieces[pieces.length - 1] = merged
    } else {
      pieces.push(block)
    }
  }
  return pieces
}

/** « 2.1 Durée » → 2.1 ; « Chapitre 3 — Tarifs » → 3 ; « Bilan de 2024 » → rien. */
function sectionNumber(title = ''): string | null {
  return /^(?:(?:article|chapitre|chapter|section|partie|part|titre|annexe|appendix)\s+)?(\d+(?:\.\d+)*)(?![\d%€])/i.exec(title)?.[1] ?? null
}

export async function chunkDocument(
  markdown: string,
  meta: ChunkedMeta,
): Promise<Chunk[]> {
  const header = meta.doc_version ? `${meta.title} (version ${meta.doc_version})` : meta.title
  const synonyms = meta.synonyms?.length ? `\n[Related terms: ${meta.synonyms.join(', ')}]` : ''
  const chunks: Chunk[] = []

  for (const { path, body } of splitByHeadings(markdown)) {
    // Ce préfixe situe l'extrait : sans lui, « 21 jours » ne dit pas de quoi il s'agit
    const prefix = [header, ...path].join(' > ')
    for (const piece of await splitBody(body)) {
      const content = `${prefix}\n\n${piece}`
      const indexedContent = content + synonyms
      chunks.push({
        position: chunks.length,
        headingPath: path.join(' > ') || meta.title,
        section: sectionNumber(path.at(-1)),
        content,
        indexedContent,
        tokenCount: countTokens(indexedContent),
      })
    }
  }
  return chunks
}
