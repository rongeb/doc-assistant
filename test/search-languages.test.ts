// Une question en anglais, sa réponse dans un document français, et un gros document anglais sans rapport.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, it } from 'node:test'
import { readDocument } from '../src/ingestion/document.ts'
import { indexDocument } from '../src/ingestion/indexer.ts'
import { hybridSearch } from '../src/search/hybrid.ts'
import type { Embeddings } from '../src/services/embeddings.ts'
import { createDatabase } from './helpers/database.ts'

const RETAINED = 5
const provided = <T>(found: T[]) => found.slice(0, RETAINED)
let database: Awaited<ReturnType<typeof createDatabase>>

/** Comme un vrai modèle, rapproche les langues : les livres d'un côté, le reste de l'autre. */
const embed = async (text: string) => (/livre|book\?/i.test(text) ? [1, 0.1] : [0.1, 1])
const embeddings: Embeddings = { name: 'fake', dimensions: 2, embed, embedBatch: (texts) => Promise.all(texts.map(embed)) }
const search = (question: string) => hybridSearch(database.db, embeddings, question)

before(async () => {
  database = await createDatabase(2)
  const { meta } = readDocument(await readFile('corpus/example/library-rules.md', 'utf8'))
  const add = (id: string, markdown: string) =>
    indexDocument(database.db, embeddings, { meta: { ...meta, id, title: id, collection: id, related_references: [] }, markdown })
  await add('rules', '## 1 Prêt\n\nUn livre se garde 21 jours.')
  await add('cloud', Array.from({ length: 60 }, (_, i) =>
    `## ${i + 1} Service ${i + 1}\n\nHow can I use it? You can keep a copy for a long time: QX${i + 1}.`).join('\n\n'))
})
after(() => database.close())

it('les mots vides anglais ne comptent pas dans la recherche par les mots', async () => {
  const found = await search('How can I do it?')
  assert.ok(found.length > 0)
  assert.ok(found.every((c) => c.scoreLexical === null))
})

it('une question faite seulement de mots vides ne fait pas échouer la recherche', async () => {
  assert.ok((await search('a ?!')).length > 0)
})

it('le meilleur extrait par le sens est fourni, même si tous les autres partagent des mots avec la question', async () => {
  const found = await search('How long can I keep a book?')
  assert.ok(found.filter((c) => c.scoreLexical !== null).length > RETAINED)
  assert.ok(provided(found).some((c) => c.documentId === 'rules'))
})

it('un mot exact reste trouvé, même loin par le sens', async () => {
  assert.ok(provided(await search('Garder un livre QX42')).some((c) => c.section === '42'))
})
