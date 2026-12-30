// La vraie application, avec PostgreSQL en mémoire et un faux modèle d'IA : résultats stables, sans clé ni coût.
import { readFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { createApp } from '../src/app.ts'
import { loadAssistant } from '../src/assistant.ts'
import { loadConfig } from '../src/config.ts'
import { readDocument } from '../src/ingestion/document.ts'
import { PageUnreachable } from '../src/ingestion/errors.ts'
import { indexDocument } from '../src/ingestion/indexer.ts'
import { createDatabase } from '../test/helpers/database.ts'
import { DIMENSIONS, fakeServices } from '../test/helpers/services.ts'
import { createUser } from '../test/helpers/app.ts'
import { createFakeProvider } from '../test/helpers/oidc.ts'
import { ADMIN, AUTO_ADMIN, CONTRIBUTOR, FRONT, PAGE_URL, PROVIDER_PORT, QUESTIONS } from './scenarios.ts'

const config = loadConfig({
  PORT: process.env.PORT, PUBLIC_URL: FRONT, PWNED_PASSWORDS_CHECK: false,
  TRUST_PROXY: '127.0.0.1',               // chaque test se présente avec sa propre adresse (voir base.ts)
  DATABASE_URL: 'unused', OPENAI_API_KEY: 'unused', LLM_MODEL: 'fake', EMBEDDING_MODEL: 'fake',
})
const assistant = await loadAssistant('config/assistant.json')

const { services } = fakeServices(async function* ({ message, instructions }) {
  const asked = (question: string) => message.includes(question)
  if (asked(QUESTIONS.failure)) throw new Error('Simulated failure')
  if (asked(QUESTIONS.inventedSource)) { yield 'A doubtful claim [ref:E99].'; return }
  if (asked(QUESTIONS.html)) { yield '<img src=x onerror="document.title=\'pirate\'"> [ref:E1]'; return }
  const french = instructions.includes('answer in French')
  yield french ? 'Un livre se garde 21 jours [ref:E1].' : 'You can keep a book for 21 days [ref:E1].'
  if (asked(QUESTIONS.slow)) await sleep(1500)
  yield `\n\n${assistant.locales[french ? 'fr' : 'en'].disclaimer}`
})
services.reranker = {
  rerank: async (question, candidates, retained) => candidates.slice(0, retained)
    .map((c) => ({ ...c, scoreRerank: question === QUESTIONS.outOfScope ? 0.1 : 0.9 })),
}

const { db } = await createDatabase(DIMENSIONS)
await indexDocument(db, services.embeddings, readDocument(await readFile('corpus/example/library-rules.md', 'utf8')))

await createUser(db, ADMIN, 'admin')
await createUser(db, AUTO_ADMIN, 'admin')
await createUser(db, CONTRIBUTOR)
// Contrôle qualité : une question suivie et deux anciens rapports, le premier avec des échecs
await db.query(`INSERT INTO reference_questions (locale, question, expected_passages) VALUES ('en', 'How long can I keep a film?', '{example/library-rules#2.1}')`)
const result = { questionId: 'old', locale: 'en', question: 'Can I bring my zebra?', expectedPassages: ['zoo#1'], rank: null, answer: 'Yes [ref:E1].',
  provided: [{ key: 'example/library-rules#1', title: 'Règlement', heading: '1 Inscription' }] }
await db.query(`INSERT INTO quality_runs (mode, status, total, results, started_at) VALUES ('full', 'done', 2, $1::jsonb, '2026-01-02'), ('search', 'done', 0, '[]', '2026-01-03')`, [JSON.stringify([
  { ...result, problems: [{ code: 'gone', words: [] }, { code: 'missingWords', words: ['No'] }] }, { ...result, questionId: 'old-2', problems: [] },
])])
const provider = await createFakeProvider(PROVIDER_PORT)

// Aucun accès à Internet : une seule page existe
const html = '<main><h1>Opening hours</h1><p>Open 6 days a week.</p></main>'
async function fetchPage(url: string) {
  if (url !== PAGE_URL) throw new PageUnreachable()
  return { url, html, content: Buffer.from(html) }
}

const app = await createApp({ config, assistant, db, services, fetchPage, providers: { google: provider.settings } })
// La première publication de chaque processus charge l'outil de découpage : plusieurs secondes sur une machine occupée
await app.processor.warmUp()
await Promise.all([1, 2].map(() => app.processor.chunk('## Essai\n\nTexte.', { title: 'Essai' })))
await app.listen({ port: config.PORT, host: '127.0.0.1' })
