import { removeElement } from 'domutils'
import mammoth from 'mammoth'
import { adapter } from 'parse5-htmlparser2-tree-adapter'
import * as XLSX from 'xlsx'
import type { Conversion } from './convert.ts'
import { findAll, htmlToMarkdown, innerHtml, parseHtml } from './html.ts'

export async function wordToMarkdown(file: Buffer): Promise<Conversion> {
  // Titre 1 → ##, pour rester dans les niveaux attendus par le découpage
  const { value: html } = await mammoth.convertToHtml({ buffer: file }, {
    styleMap: [
      "p[style-name='Heading 1'] => h2:fresh",
      "p[style-name='Heading 2'] => h3:fresh",
      "p[style-name='Heading 3'] => h4:fresh",
    ],
  })

  const page = parseHtml(html)
  findAll('img', page).forEach(removeElement)
  // Turndown ne convertit un tableau que si sa 1re ligne est un en-tête,
  // et les paragraphes dans les cellules cassent les lignes Markdown
  for (const p of findAll('td p, th p', page)) {
    for (const child of [...p.children]) {
      adapter.detachNode(child)
      adapter.insertBefore(p.parent!, child, p)
    }
    adapter.insertTextBefore(p.parent!, ' ', p)
    removeElement(p)
  }
  for (const td of findAll('table tr:first-child > td', page)) td.name = 'th'

  const { markdown } = htmlToMarkdown(innerHtml(page))
  const { value: sourceText } = await mammoth.extractRawText({ buffer: file })
  return { markdown, sourceText }
}

const markdownRow = (cells: string[]) =>
  `| ${cells.map((c) => String(c).replace(/\|/g, '\\|').replace(/\s*\r?\n\s*/g, ' ')).join(' | ')} |`

export async function excelToMarkdown(file: Buffer): Promise<Conversion> {
  const workbook = XLSX.read(file, { type: 'buffer', dateNF: 'dd/mm/yyyy' })
  const sheets: string[] = []
  const texts: string[] = []

  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]!
    // SheetJS écrit « 3,000.50 » : on repasse à l'écriture française « 3 000,50 »,
    // sinon « 3,000 € » se lit 3 euros
    for (const cell of Object.values(sheet) as XLSX.CellObject[]) {
      if (cell?.t === 'n' && cell.w) {
        cell.w = cell.w.replace(/,(?=\d{3})/g, ' ').replace(/(\d)\.(\d)/g, '$1,$2')
      }
    }
    // raw: false → valeurs telles qu'affichées (« 3 000 € » et non 3000)
    const [headerRow, ...rest] = XLSX.utils.sheet_to_json<string[]>(sheet,
      { header: 1, raw: false, defval: '', blankrows: false })
    if (!headerRow) continue            // la 1re ligne doit être l'en-tête

    sheets.push([`## ${name}`, '', markdownRow(headerRow), markdownRow(headerRow.map(() => '---')),
      ...rest.map(markdownRow)].join('\n'))
    texts.push(XLSX.utils.sheet_to_csv(sheet, { FS: '\t' }))
  }
  return { markdown: sheets.join('\n\n'), sourceText: texts.join('\n') }
}
