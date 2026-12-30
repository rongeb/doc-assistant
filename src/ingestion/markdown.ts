import MarkdownIt from 'markdown-it'
import { parse } from 'yaml'
import type { Conversion } from './convert.ts'

const parser = new MarkdownIt()

/** Un fichier déjà en Markdown : seuls ses titres et ses tableaux sont ramenés à l'écriture attendue par le découpage. */
export function normalizeMarkdown(file: Buffer): Conversion {
  const { title, body } = splitHeader(decode(file).replace(/\r\n?/g, '\n'))
  const lines = body.split('\n')
  const tokens = parser.parse(body, {})
  // `level` 0 : ni dans une liste, ni dans une citation ; un « # » dans un bloc de code n'est pas un titre
  const headings = tokens.flatMap((token, i) => token.type === 'heading_open' && token.level === 0
    ? [{ level: Number(token.tag[1]), text: tokens[i + 1]!.content.replace(/\n/g, ' ').trim(), map: token.map! }] : [])
    .filter((h) => h.text)
  const mainTitles = headings.filter((h) => h.level === 1)

  for (const { level, text, map: [start, end] } of headings) {
    // Un seul « # » : c'est le titre du document, qui devient ## comme dans une page web.
    // Plusieurs : ce sont des chapitres, et tout descend d'un niveau, sans dépasser ####
    const target = mainTitles.length > 1 ? Math.max(level, Math.min(level + 1, 4)) : Math.max(level, 2)
    lines.fill('', start, end)
    lines[start] = `${'#'.repeat(target)} ${text}`
  }
  for (const { type, level, map } of tokens) {
    if (type !== 'table_open' || level !== 0) continue
    // Les barres du bord sont facultatives en Markdown, mais le découpage reconnaît un tableau à la première
    for (let i = map![0]; i < map![1]; i++) lines[i] = withBorders(lines[i]!.trim())
  }
  return {
    title: title ?? (mainTitles.length === 1 ? plainText(mainTitles[0]!.text) : undefined),
    markdown: lines.join('\n').trim(),
    sourceText: body,
  }
}

const withBorders = (row: string) => row.startsWith('|') ? row : `| ${row}${/(?<!\\)\|$/.test(row) ? '' : ' |'}`

/** « **Aide** et [prêt](x) » → « Aide et prêt » */
const plainText = (inline: string) => parser.parseInline(inline, {})[0]!.children!
  .filter((t) => t.type === 'text' || t.type === 'code_inline').map((t) => t.content).join('').trim()

/** UTF-8, sinon les encodages des anciens fichiers Windows. */
function decode(file: Buffer): string {
  if (file[0] === 0xff && file[1] === 0xfe) return new TextDecoder('utf-16le').decode(file)
  if (file.includes(0)) throw new Error('Binary content in a Markdown file')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file)
  } catch {
    return new TextDecoder('windows-1252').decode(file)
  }
}

/**
 * En-tête YAML, courant dans les fichiers Markdown : il quitte le texte, et seul son titre est repris.
 * Le reste (statut, validation, catégorie…) se décide dans l'application, jamais dans un fichier déposé.
 */
function splitHeader(text: string): { title?: string; body: string } {
  const m = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text)
  if (!m) return { body: text }
  let header: unknown
  try { header = parse(m[1]!) } catch { return { body: text } }
  // Autrement, « --- » n'est qu'un trait de séparation
  if (typeof header !== 'object' || header === null || Array.isArray(header)) return { body: text }
  const { title } = header as { title?: unknown }
  return { title: typeof title === 'string' && title.trim() ? title.trim() : undefined, body: text.slice(m[0].length) }
}
