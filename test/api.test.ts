import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { createApp } from '../src/app.ts'
import { loadAssistant, type Assistant } from '../src/assistant.ts'
import { loadConfig } from '../src/config.ts'
import { readDocument, type Metadata } from '../src/ingestion/document.ts'
import { indexDocument } from '../src/ingestion/indexer.ts'
import { addRelatedReferences, hybridSearch } from '../src/search/hybrid.ts'
import { createReranker } from '../src/services/reranker.ts'
import type { Services } from '../src/services/index.ts'
import { createDatabase } from './helpers/database.ts'
import { DIMENSIONS, fakeServices } from './helpers/services.ts'

const ORIGIN = 'http://front.test'
const ID = 'example/library-rules'
const SESSION = '11111111-1111-4111-8111-111111111111'

const env = {
  DATABASE_URL: 'postgres://inutilise', OPENAI_API_KEY: 'unused', LLM_MODEL: 'x', EMBEDDING_MODEL: 'x',
  ALLOWED_ORIGINS: ORIGIN,
}

let database: Awaited<ReturnType<typeof createDatabase>>
let db: Pool
let assistant: Assistant
let example: ReturnType<typeof readDocument>
const { embeddings } = fakeServices().services

before(async () => {
  database = await createDatabase(DIMENSIONS)
  db = database.db
  assistant = await loadAssistant('config/assistant.json')
  example = readDocument(await readFile(`corpus/${ID}.md`, 'utf8'))
  await indexDocument(db, embeddings, example)
})
after(() => database.close())

async function withApp(services: Services, run: (app: FastifyInstance) => Promise<void>, overrides = {}) {
  const app = await createApp({ config: loadConfig({ ...env, ...overrides }), assistant, db, services })
  try { await run(app) } finally { await app.close() }
}

function readStream(body: string) {
  const events = body.split('\n\n').filter(Boolean).map((block) => {
    const [name, data] = block.split('\n')
    return { name: name!.slice(7), data: JSON.parse(data!.slice(6)) }
  })
  return { names: events.map((e) => e.name), get: (name: string) => events.find((e) => e.name === name)?.data }
}

const ask = (app: FastifyInstance, payload: object = { question: 'Durée du prêt d\'un livre ?', locale: 'fr', sessionId: SESSION }) =>
  app.inject({ method: 'POST', url: '/api/questions', headers: { origin: ORIGIN }, payload })

describe('indexation et recherche (pgvector)', () => {
  const variant = (meta: Partial<Metadata>, markdown = '## 1 Zèbres\n\nLes zèbres dorment debout.') =>
    ({ meta: { ...example.meta, ...meta }, markdown })
  const search = async (question: string, filters = {}) =>
    (await hybridSearch(db, embeddings, question, filters)).map((c) => `${c.documentId}#${c.section}`)

  it('retrouve la bonne section, avec ses deux scores', async () => {
    const [first] = await hybridSearch(db, embeddings, 'Que se passe-t-il si un document est perdu ou abîmé ?')
    assert.equal(first!.section, '2.3')
    assert.ok(first!.scoreDense! > 0)
    assert.ok(first!.scoreLexical! > 0)
  })

  it('ne réindexe que si le contenu ou les métadonnées changent', async () => {
    const doc = variant({ id: 'zebres', status: 'draft' })
    assert.equal((await indexDocument(db, embeddings, doc)).status, 'indexed')
    assert.equal((await indexDocument(db, embeddings, doc)).status, 'unchanged')
    assert.ok(!(await search('zèbres')).includes('zebres#1'), 'un brouillon ne doit pas sortir')

    assert.equal((await indexDocument(db, embeddings, variant({ id: 'zebres' }))).status, 'indexed')
    assert.equal((await search('zèbres'))[0], 'zebres#1')
  })

  it('filtre par collection, étiquette, type et date', async () => {
    await indexDocument(db, embeddings, variant({
      id: 'girafes', collection: 'savane', document_type: 'fiche', tags: ['girafe'],
      effective_date: '2020-01-01', expiry_date: '2020-12-31',
    }, '## 1 Girafes\n\nLes girafes mangent des feuilles.'))
    const june2020 = { referenceDate: '2020-06-01' }
    assert.ok(!(await search('girafes')).includes('girafes#1'), 'document périmé')
    assert.deepEqual(await search('girafes', june2020), ['girafes#1'])
    assert.deepEqual(await search('girafes', { ...june2020, collection: 'Savane', tags: ['girafe', 'x'], documentTypes: ['fiche'] }), ['girafes#1'])
    assert.deepEqual(await search('girafes', { ...june2020, collection: 'example' }), [])
    assert.deepEqual(await search('girafes', { ...june2020, collection: 'general', tags: ['girafe'] }), ['girafes#1'], '« Général » cherche partout')
    assert.deepEqual(await search('girafes', { ...june2020, tags: ['x'] }), [])
    assert.deepEqual(await search('girafes', { ...june2020, documentTypes: ['x'] }), [])
  })

  it('ajoute les sections liées, du même document ou d\'un autre', async () => {
    await indexDocument(db, embeddings, variant({ id: 'liens', related_references: ['2', `${ID}#2.2`] },
      '## 1 Okapis\n\nLes okapis vivent en forêt.\n\n## 2 Suite\n\nAutre chose.'))
    const [okapi] = await hybridSearch(db, embeddings, 'okapis forêt', {}, 1)
    const complete = await addRelatedReferences(db, [okapi!])
    assert.deepEqual(complete.map((c) => `${c.documentId}#${c.section}`), ['liens#1', `${ID}#2.2`, 'liens#2'])
    assert.ok(complete[1]!.headingPath.includes('Retards'))
  })

  it('n\'ajoute pas une section liée périmée ou pas encore en vigueur', async () => {
    const add = (id: string, meta: Partial<Metadata>) => indexDocument(db, embeddings, variant({ id, related_references: [], ...meta }))
    await add('ancien', { effective_date: '2020-01-01', expiry_date: '2020-12-31' })
    await add('futur', { effective_date: '2999-01-01' })
    await add('actuel', {})
    await indexDocument(db, embeddings, variant({ id: 'renvois', related_references: ['ancien#1', 'futur#1', 'actuel#1'] },
      '## 1 Tapirs\n\nLes tapirs nagent bien.'))
    const [tapir] = await hybridSearch(db, embeddings, 'tapirs nagent', {}, 1)
    const linked = async (filters = {}) =>
      (await addRelatedReferences(db, [tapir!], filters)).slice(1).map((c) => c.documentId)
    assert.deepEqual(await linked(), ['actuel'])
    assert.deepEqual(await linked({ referenceDate: '2020-06-01' }), ['ancien'])
  })
})

describe('POST /api/questions', () => {
  const disclaimer = () => assistant.locales.fr.disclaimer

  it('répond en flux, cite et journalise ; l\'avis est enregistré', async () => {
    const { services, requests } = fakeServices(() => ['21 jours ', `[ref:E1]. ${disclaimer()}`])
    await withApp(services, async (app) => {
      const res = await ask(app)
      assert.equal(res.statusCode, 200)
      assert.match(res.headers['content-type'] as string, /^text\/event-stream/)
      assert.equal(res.headers['access-control-allow-origin'], ORIGIN)

      const stream = readStream(res.body)
      assert.deepEqual(stream.names, ['sources', 'text', 'text', 'done'])
      assert.equal(stream.get('sources')[0].id, 'E1')
      assert.match(requests[0]!.message, /<excerpt id="E1"[\s\S]*<question>\nDurée du prêt/)

      const { exchangeId } = stream.get('done')
      const rating = (id: string) => app.inject({ method: 'POST', url: '/api/feedback', payload: { exchangeId: id, value: -1 } })
      assert.equal((await rating(exchangeId)).statusCode, 204)
      assert.equal((await rating(SESSION)).statusCode, 404)
      const { rows: [exchange] } = await db.query('SELECT * FROM exchanges WHERE id = $1', [exchangeId])
      assert.equal(exchange.rating, -1)
      assert.equal(exchange.locale, 'fr')
      assert.equal(exchange.tokens_in, 10)
      assert.equal(exchange.session_id, SESSION)
      assert.deepEqual(exchange.alerts, [])
      assert.ok(exchange.chunk_ids.length > 0)
    })
  })

  it('répond dans la langue demandée, en anglais par défaut', async () => {
    const { services, requests } = fakeServices(() => ['Yes [ref:E1].'])
    await withApp(services, async (app) => {
      await ask(app, { question: 'How long can I keep a book?' })
      await ask(app, { question: 'Durée du prêt ?', locale: 'fr' })
      assert.match(requests[0]!.instructions, /Always answer in English/)
      assert.ok(requests[0]!.instructions.includes(assistant.locales.en.disclaimer))
      assert.match(requests[1]!.instructions, /Always answer in French/)
      assert.ok(requests[1]!.instructions.includes(disclaimer()))
      assert.equal((await ask(app, { question: 'Una pregunta', locale: 'es' })).statusCode, 400)
    })
  })

  it('remplace une réponse qui invente une source', async () => {
    await withApp(fakeServices(() => ['Oui [ref:E99].']).services, async (app) => {
      const stream = readStream((await ask(app)).body)
      assert.equal(stream.get('replacement'), assistant.locales.fr.messages.cautious)
      const { rows: [exchange] } = await db.query('SELECT alerts FROM exchanges WHERE id = $1', [stream.get('done').exchangeId])
      assert.deepEqual(exchange.alerts, ['Invented citations: E99', 'Missing disclaimer'])
    })
  })

  it('ne sollicite pas le LLM hors périmètre', async () => {
    const { services, requests } = fakeServices()
    services.reranker = { rerank: async (_q, c) => c.slice(0, 1).map((x) => ({ ...x, scoreRerank: 0.1 })) }
    await withApp(services, async (app) => {
      const stream = readStream((await ask(app)).body)
      assert.deepEqual(stream.names, ['sources', 'text', 'done'])
      assert.equal(stream.get('text'), assistant.locales.fr.messages.outOfScope)
      assert.equal(requests.length, 0)
    })
  })

  it('signale proprement une panne du LLM', async () => {
    await withApp(fakeServices(() => { throw new Error('secret interne') }).services, async (app) => {
      const { body } = await ask(app)
      assert.deepEqual(readStream(body).names, ['sources', 'error'])
      assert.deepEqual(readStream(body).get('error'), { code: 'ANSWER_FAILED' })
      assert.doesNotMatch(body, /secret/)
    })
  })

  it('une panne avant le flux donne une erreur 500 sans détail', async () => {
    const { services } = fakeServices()
    services.embeddings = { ...services.embeddings, embed: async () => { throw new Error('secret interne') } }
    await withApp(services, async (app) => {
      const res = await ask(app)
      assert.equal(res.statusCode, 500)
      assert.equal(res.json().message, 'Internal error')
    })
  })

  it('refuse une demande invalide et limite le débit', async () => {
    await withApp(fakeServices().services, async (app) => {
      assert.equal((await ask(app, { question: 'a' })).statusCode, 400)
      assert.equal((await ask(app, { question: 'Une question', filters: { referenceDate: 'hier' } })).statusCode, 400)
      const codes = await Promise.all(Array.from({ length: 25 }, async () => (await ask(app, { question: 'a' })).statusCode))
      assert.ok(codes.includes(429))
    })
  })
})

describe('reranker', () => {
  it('en panne, garde l\'ordre de la recherche', async () => {
    const candidates = await hybridSearch(db, embeddings, 'livre')
    let reported = false
    const reranker = createReranker({ url: 'http://127.0.0.1:1/', model: 'x', key: 'x', onFailure: () => { reported = true } })
    assert.deepEqual(await reranker.rerank('livre', candidates, 2), candidates.slice(0, 2))
    assert.ok(reported)
  })
})

describe('catégories', () => {
  it('liste ceux des documents en service, sans doublon de majuscules', async () => {
    const add = (id: string, collection: string, more: Partial<Metadata> = {}) =>
      indexDocument(db, embeddings, { meta: { ...example.meta, id, collection, related_references: [], ...more }, markdown: '## 1 Zébus\n\nTexte.' })
    await add('t1', 'Java')
    await add('t2', 'java')
    await add('t3', 'Java')
    await add('t4', 'Perdu', { expiry_date: '2020-01-01' })
    await add('t5', 'Archive', { status: 'archived' })
    await withApp(fakeServices().services, async (app) => {
      assert.deepEqual((await app.inject('/api/collections')).json(), ['general', 'Java'])
    })
  })

  it('la question ne cherche que dans la catégorie choisie, et la retient', async () => {
    await withApp(fakeServices().services, async (app) => {
      const stream = readStream((await ask(app, { question: 'Zébus ?', filters: { collection: 'JAVA' } })).body)
      assert.equal(stream.get('sources').length, 3)
      const { rows: [exchange] } = await db.query('SELECT collection FROM exchanges WHERE id = $1', [stream.get('done').exchangeId])
      assert.equal(exchange.collection, 'JAVA')

      const everywhere = readStream((await ask(app, { question: 'Zébus ?', filters: { collection: 'General' } })).body)
      assert.ok(everywhere.get('sources').some((s: { document: string }) => s.document === example.meta.title), '« Général » ne limite pas la recherche')
      const { rows: [general] } = await db.query('SELECT collection FROM exchanges WHERE id = $1', [everywhere.get('done').exchangeId])
      assert.equal(general.collection, null)
      assert.equal((await ask(app, { question: 'Zébus ?', filters: { collection: 'x'.repeat(201) } })).statusCode, 400)
    })
  })
})

describe('autres routes', () => {
  it('/api/info n\'expose pas les consignes ; /api/health répond', async () => {
    await withApp(fakeServices().services, async (app) => {
      const info = (await app.inject('/api/info')).json()
      assert.deepEqual(Object.keys(info).sort(), ['contact', 'description', 'name', 'retentionDays', 'suggestions'])
      assert.equal(info.retentionDays, 90)
      assert.equal(info.name, assistant.locales.en.name)
      assert.equal((await app.inject('/api/info?locale=fr')).json().name, assistant.locales.fr.name)
      assert.equal((await app.inject('/api/info?locale=es')).statusCode, 400)
      assert.deepEqual((await app.inject('/api/health')).json(), { status: 'ok' })
      assert.equal((await app.inject('/inconnu')).statusCode, 404)
    })
  })
})
