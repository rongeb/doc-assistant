// npm run import-site -- https://exemple.fr/sitemap.xml [motif d'URL] [dossier du corpus]
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { XMLParser } from 'fast-xml-parser'
import { checkStructure } from '../src/ingestion/checks.ts'
import { draftMetadata, writeDocument } from '../src/ingestion/document.ts'
import { htmlToMarkdown } from '../src/ingestion/html.ts'

const [sitemap, urlPattern = '.', folder = 'corpus/site'] = process.argv.slice(2)
if (!sitemap) {
  console.error('Usage: npm run import-site -- <sitemap.xml> [URL pattern] [folder]')
  process.exit(1)
}

async function download(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.text()
}

const parser = new XMLParser({ isArray: (name) => name === 'url' })
const { urlset } = parser.parse(await download(sitemap)) as { urlset?: { url?: { loc: string }[] } }
const pattern = new RegExp(urlPattern)
const urls = (urlset?.url ?? []).map((u) => u.loc).filter((u) => pattern.test(u))
console.log(`${urls.length} page(s) to import`)

await mkdir(folder, { recursive: true })
let failures = 0
for (const url of urls) {
  try {
    const { title, markdown } = htmlToMarkdown(await download(url), url)
    const meta = draftMetadata({ name: new URL(url).pathname, type: 'html', title, url })
    await writeFile(join(folder, `${meta.id}.md`), writeDocument({ meta, markdown }), { flag: 'wx' })
    console.log(`${url} → ${meta.id}.md`)
    for (const a of checkStructure(markdown)) console.warn(`  to check: ${a.message}`)
  } catch (e) {
    failures++
    console.error(`${url}: ${(e as Error).message}`)
  }
  await sleep(500)          // ne pas surcharger le site
}
process.exitCode = failures ? 1 : 0
