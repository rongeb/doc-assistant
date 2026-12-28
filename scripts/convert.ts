// npm run convert -- chemin/du/fichier.docx [dossier du corpus]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import { convertFile, FORMATS } from '../src/ingestion/convert.ts'
import { writeDocument } from '../src/ingestion/document.ts'

const [source, folder = 'corpus'] = process.argv.slice(2)
if (!source) {
  console.error(`Usage: npm run convert -- <file> [folder]\nFormats: ${FORMATS.join(', ')}`)
  process.exit(1)
}

const { meta, markdown, alerts } = await convertFile(await readFile(source), basename(source))
await mkdir(folder, { recursive: true })
const target = join(folder, `${basename(source, extname(source))}.md`)
await writeFile(target, writeDocument({ meta, markdown }), { flag: 'wx' })          // n'écrase jamais un document déjà relu
console.log(`${target} created as a draft`)
for (const a of alerts) console.warn(`  to check: ${a.message}`)
