import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, beforeEach, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { loadAssistant, type Assistant } from '../src/assistant.ts'
import type { Run } from '../src/db/quality.ts'
import { readDocument, type Metadata } from '../src/ingestion/document.ts'
import { indexDocument } from '../src/ingestion/indexer.ts'
import { evaluateQuestion, type Mode, type ReferenceQuestion } from '../src/quality/evaluate.ts'
import { createQualityRunner } from '../src/quality/runner.ts'
import type { WriteRequest } from '../src/services/writer.ts'
import { createBrowser, createTestApp, createUser, type Browser } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { DIMENSIONS, fakeServices } from './helpers/services.ts'

const RULES = 'example/library-rules'
const LOAN = `${RULES}#2.1`
let database: Awaited<ReturnType<typeof createDatabase>>
let db: Pool
let assistant: Assistant
let example: ReturnType<typeof readDocument>

/** Le faux modèle : chaque test décide de sa réponse. */
let respond: (request: WriteRequest) => Iterable<string> | AsyncIterable<string>
const { services, requests } = fakeServices((request) => respond(request))
const { rerank } = services.reranker

const add = (meta: Partial<Metadata>, markdown: string) => indexDocument(db, services.embeddings, { meta: { ...example.meta, ...meta }, markdown })

before(async () => {
  database = await createDatabase(DIMENSIONS)
  db = database.db
  assistant = await loadAssistant('config/assistant.json')
  example = readDocument(await readFile(`corpus/${RULES}.md`, 'utf8'))
  await indexDocument(db, services.embeddings, example)
  await add({ id: 'animals', title: 'Animaux', related_references: [] }, '## Zèbres\n\nLes zèbres dorment debout.')
})
after(() => database.close())
beforeEach(() => {
  respond = () => ['Un livre se garde 21 jours [ref:E1].']
  requests.length = 0
  services.reranker.rerank = rerank
})

const reference = (fields: Partial<ReferenceQuestion> = {}): ReferenceQuestion => ({
  id: 'q', locale: 'fr', question: 'Durée du prêt d\'un livre ?', collection: null, expectedPassages: [LOAN], mustContain: [], mustNotContain: [], ...fields,
})

describe('contrôle d\'une question', () => {
  const evaluate = (fields: Partial<ReferenceQuestion> = {}, mode: Mode = 'full', search = {}) =>
    evaluateQuestion({ db, services, assistant: { ...assistant, search: { ...assistant.search, ...search } } }, reference(fields), mode)
  const problems = async (...args: Parameters<typeof evaluate>) => (await evaluate(...args)).problems.map((p) => p.code)

  it('le contrôle rapide ne fait jamais rédiger le modèle', async () => {
    const result = await evaluate({ mustContain: ['absent'] }, 'search')
    assert.deepEqual(result.problems, [])
    assert.equal(result.rank, 1)
    assert.equal(result.answer, null)
    assert.equal(result.provided[0]!.key, LOAN)
    assert.equal(requests.length, 0)
  })

  it('le contrôle complet pose la question comme un visiteur', async () => {
    const result = await evaluate({ mustContain: ['21 JOURS'], mustNotContain: ['30 jours'] })
    assert.deepEqual(result.problems, [])
    assert.equal(result.answer, 'Un livre se garde 21 jours [ref:E1].')
    assert.match(requests[0]!.message, /Durée du prêt d'un livre/)
    assert.match(requests[0]!.instructions, /answer in French/)
  })

  it('un document entier, ou une section sans numéro, peut être attendu', async () => {
    assert.deepEqual(await problems({ expectedPassages: [RULES] }, 'search'), [])
    assert.deepEqual(await problems({ question: 'Comment dorment les zèbres ?', expectedPassages: ['animals#Zèbres'] }, 'search'), [])
  })

  it('distingue les raisons pour lesquelles le bon passage n\'est pas fourni', async () => {
    assert.deepEqual(await problems({ expectedPassages: ['disparu#1'] }, 'search'), ['gone'])
    const zebra = { expectedPassages: ['animals#Zèbres'] }
    assert.deepEqual(await problems(zebra, 'search', { candidates: 1 }), ['notFound'])
    assert.deepEqual(await problems(zebra, 'search', { retained: 1 }), ['rankedTooLow'])
    services.reranker.rerank = async (_q, found, n) => found.slice(0, n).map((c) => ({ ...c, scoreRerank: 0.1 }))
    assert.deepEqual(await problems({}, 'search'), ['belowThreshold'])
  })

  it('un document archivé ou périmé n\'est plus en service', async () => {
    await add({ id: 'old', title: 'Ancien', expiry_date: '2020-01-01' }, '## 1 Girafes\n\nLes girafes mangent des feuilles.')
    await add({ id: 'closed', title: 'Archivé', status: 'archived' }, '## 1 Girafes\n\nLes girafes mangent des feuilles.')
    for (const document of ['old', 'closed']) {
      assert.deepEqual(await problems({ question: 'Que mangent les girafes ?', expectedPassages: [`${document}#1`] }, 'search'), ['gone'], document)
    }
  })

  it('une catégorie limite la recherche ; un passage passé dans une autre catégorie n\'y est plus', async () => {
    await add({ id: 'snakes', title: 'Serpents', collection: 'Savane' }, '## 1 Serpents\n\nLes serpents ont froid.')
    const fields = { question: 'Serpents ?', expectedPassages: ['snakes#1'] }
    const result = await evaluate({ ...fields, collection: 'savane' }, 'search')
    assert.deepEqual([result.problems, result.collection, result.provided.map((p) => p.key)], [[], 'savane', ['snakes#1']])
    await add({ id: 'boats', title: 'Bateaux', collection: 'Port' }, '## 1 Bateaux\n\nLes bateaux flottent.')
    assert.deepEqual(await problems({ ...fields, collection: 'Port' }, 'search'), ['gone'])
    assert.deepEqual(await problems({ ...fields, collection: 'general' }, 'search'), [], '« Général » cherche partout')
  })

  it('une section liée, jointe à la réponse, compte comme fournie', async () => {
    await add({ id: 'linked', title: 'Lié', related_references: [`${RULES}#3`] }, '## 1 Koalas\n\nLes koalas grimpent.')
    const fields = { question: 'Koalas ?', expectedPassages: [`${RULES}#3`] }
    assert.deepEqual(await problems(fields, 'search', { retained: 1 }), [])
  })

  it('signale les mots manquants, interdits et les sources inventées', async () => {
    respond = () => ['Je vous conseille un film [ref:E42].']
    const { problems: found } = await evaluate({ mustContain: ['21 jours', 'film'], mustNotContain: ['je vous conseille'] })
    assert.deepEqual(found, [
      { code: 'missingWords', words: ['21 jours'] }, { code: 'forbiddenWords', words: ['je vous conseille'] },
      { code: 'inventedSource', words: ['E42'] },
    ])
  })

  it('hors sujet : l\'assistant doit dire qu\'il ne sait pas ; sinon, il ne doit pas le dire', async () => {
    const { outOfScope } = assistant.locales.fr.messages
    const offTopic = { question: 'Quelle est la capitale du Pérou ?', expectedPassages: [] }
    respond = () => ['Lima.']
    assert.deepEqual(await problems(offTopic), ['answeredOffTopic'])
    respond = () => [outOfScope.replaceAll('\'', '’')]
    assert.deepEqual(await problems(offTopic), [])
    assert.deepEqual(await problems({ mustContain: ['21 jours'] }), ['refused'])
  })
})

describe('écran de contrôle', () => {
  let app: FastifyInstance
  let admin: Browser
  before(async () => {
    app = await createTestApp(db, { services })
    await Promise.all([createUser(db, 'admin@x.test', 'admin'), createUser(db, 'author@x.test')])
    admin = createBrowser(app)
    await admin.login('admin@x.test')
  })
  after(() => app.close())
  beforeEach(async () => { await db.query('DELETE FROM reference_questions'); await db.query('DELETE FROM quality_runs') })

  const { id: _, ...fields } = reference()
  const create = async (body: object = {}) => (await admin.send('POST', '/api/quality/questions', { ...fields, ...body })).json().id as string
  const start = (mode: Mode, browser = admin) => browser.send('POST', '/api/quality/checks', { mode })
  const read = async (id: string) => (await admin.send('GET', `/api/quality/checks/${id}`)).json() as Run
  async function finished(id: string): Promise<Run> {
    for (;;) {
      const run = await read(id)
      if (run.status !== 'running') return run
      await new Promise((resolve) => { setTimeout(resolve, 5) })
    }
  }
  const check = async (mode: Mode) => finished((await start(mode)).json().id)

  it('réservé aux administrateurs', async () => {
    const author = createBrowser(app)
    const routes = [
      ['GET', 'questions'], ['POST', 'questions'], ['GET', 'passages'], ['GET', 'visitor-questions'], ['GET', 'checks'], ['POST', 'checks'],
    ] as const
    for (const [method, path] of routes) assert.equal((await author.send(method, `/api/quality/${path}`)).statusCode, 401, path)
    await author.login('author@x.test')
    for (const [method, path] of routes) assert.equal((await author.send(method, `/api/quality/${path}`)).statusCode, 403, path)
    assert.equal((await admin.send('POST', '/api/quality/checks', { mode: 'full' }, { origin: 'https://evil.test' })).statusCode, 403)
  })

  it('ajoute, modifie et supprime une question de référence', async () => {
    const id = await create({ mustContain: ['21 jours'] })
    const list = async () => (await admin.send('GET', '/api/quality/questions')).json()
    assert.deepEqual(await list(), [{ id, ...fields, mustContain: ['21 jours'] }])
    await admin.send('POST', '/api/collections', { name: 'Java' })
    assert.equal((await admin.send('PUT', `/api/quality/questions/${id}`, { ...fields, collection: 'Java', expectedPassages: [] })).statusCode, 204)
    assert.deepEqual([(await list())[0].expectedPassages, (await list())[0].collection], [[], 'Java'])
    for (const collection of ['', 'General']) {
      assert.equal((await admin.send('PUT', `/api/quality/questions/${id}`, { ...fields, collection })).statusCode, 204)
      assert.equal((await list())[0].collection, null)
    }
    assert.equal((await admin.send('DELETE', `/api/quality/questions/${id}`)).statusCode, 204)
    assert.equal((await admin.send('DELETE', `/api/quality/questions/${id}`)).json().error, 'UNKNOWN_QUESTION')
    assert.equal((await admin.send('PUT', `/api/quality/questions/${id}`, fields)).json().error, 'UNKNOWN_QUESTION')
    assert.equal((await admin.send('POST', '/api/quality/questions', { ...fields, question: '   ' })).statusCode, 400)
  })

  it('refuse au-delà de 200 questions', async () => {
    await db.query(`INSERT INTO reference_questions (locale, question) SELECT 'fr', 'Question ' || n FROM generate_series(1, 200) n`)
    const res = await admin.send('POST', '/api/quality/questions', fields)
    assert.deepEqual([res.statusCode, res.json().error], [409, 'TOO_MANY_REFERENCE_QUESTIONS'])
  })

  it('propose les passages publiés, dans l\'ordre du document', async () => {
    const passages = (await admin.send('GET', '/api/quality/passages')).json() as { key: string; documentId: string; heading: string; collection: string }[]
    assert.deepEqual(passages.filter((p) => p.documentId === RULES).map((p) => p.key.split('#')[1]), ['1', '2.1', '2.2', '2.3', '3'])
    assert.equal(passages.find((p) => p.key === LOAN)!.heading, '2 Emprunter > 2.1 Durée du prêt')
    assert.equal(passages.find((p) => p.key === 'animals#Zèbres')!.collection, 'general')
    assert.ok(!passages.some((p) => p.documentId === 'closed'), 'pas les documents archivés')
  })

  describe('questions des visiteurs', () => {
    beforeEach(async () => { await db.query('DELETE FROM exchanges') })
    type List = { hasMore: boolean; items: { question: string; collection: string | null; goodRatings: number; badRatings: number; askedAt: string }[] }
    const ask = (question: string, day: string, rating: number | null = null, collection: string | null = null) => db.query(
      `INSERT INTO exchanges (id, locale, question, chunk_ids, answer, prompt_version, llm_model, embedding_model, latency_ms, rating, collection, created_at)
       VALUES (gen_random_uuid(), 'fr', $1, '{}', 'x', 'x', 'x', 'x', 1, $2, $3, $4)`, [question, rating, collection, `${day}T12:00:00Z`])
    const list = async (query = '') => (await admin.send('GET', `/api/quality/visitor-questions${query}`)).json() as List
    const names = async (query = '') => (await list(query)).items.map((q) => q.question.toLowerCase())

    it('les plus récentes d\'abord, avec leurs avis, sans doublon ni question déjà suivie', async () => {
      await ask('Où garer mon vélo ?', '2026-01-01', -1)
      await ask('Horaires ?', '2026-01-02', 1)
      await ask('horaires ?', '2026-01-05', -1)
      await ask('HORAIRES ?', '2026-01-03', 1)
      await ask(fields.question.toUpperCase(), '2026-01-09', -1)
      await create()
      await ask('Un type ?', '2026-01-03', null, 'Java')
      await ask('un type ?', '2026-01-04', null, 'java')
      await ask(fields.question, '2026-01-06', null, 'Java')         // suivie pour toutes les catégories, pas pour celle-ci
      const { items, hasMore } = await list()
      assert.equal(hasMore, false)
      assert.deepEqual(items.map((q) => [q.question.toLowerCase(), q.collection?.toLowerCase(), q.goodRatings, q.badRatings, q.askedAt.slice(0, 10)]), [
        [fields.question.toLowerCase(), 'java', 0, 0, '2026-01-06'], ['horaires ?', undefined, 2, 1, '2026-01-05'],
        ['un type ?', 'java', 0, 0, '2026-01-04'], ['où garer mon vélo ?', undefined, 0, 1, '2026-01-01'],
      ])
    })

    it('se filtre par note et par date', async () => {
      await ask('Bien ?', '2026-01-01', 1)
      await ask('Mal ?', '2026-01-02', -1)
      await ask('Sans avis ?', '2026-01-03')
      assert.deepEqual(await names('?rating=good'), ['bien ?'])
      assert.deepEqual(await names('?rating=bad'), ['mal ?'])
      assert.deepEqual(await names('?from=2026-01-02T00:00:00Z'), ['sans avis ?', 'mal ?'])
      assert.deepEqual(await names('?from=2026-01-02T00:00:00Z&before=2026-01-03T00:00:00Z'), ['mal ?'])
      assert.deepEqual(await names('?rating=good&from=2026-01-02T00:00:00Z'), [])
      for (const query of ['?rating=ugly', '?from=hier', '?limit=0', '?limit=100000']) {
        assert.equal((await admin.send('GET', `/api/quality/visitor-questions${query}`)).statusCode, 400, query)
      }
    })

    it('50 par défaut, davantage sur demande', async () => {
      await db.query(
        `INSERT INTO exchanges (id, locale, question, chunk_ids, answer, prompt_version, llm_model, embedding_model, latency_ms, created_at)
         SELECT gen_random_uuid(), 'fr', 'Question ' || n, '{}', 'x', 'x', 'x', 'x', 1, '2026-01-01'::timestamptz + n * interval '1 minute' FROM generate_series(1, 60) n`)
      const first = await list()
      assert.deepEqual([first.items.length, first.hasMore, first.items[0]!.question], [50, true, 'Question 60'])
      const all = await list('?limit=100')
      assert.deepEqual([all.items.length, all.hasMore, all.items.at(-1)!.question], [60, false, 'Question 1'])
      assert.equal((await list('?limit=60')).hasMore, false)
    })
  })

  it('le contrôle rapide laisse de côté les questions hors sujet', async () => {
    assert.equal((await start('search')).json().error, 'NO_REFERENCE_QUESTIONS')
    await create({ expectedPassages: [] })
    assert.equal((await start('search')).json().error, 'NO_REFERENCE_QUESTIONS')
    const id = await create()
    const run = await check('search')
    assert.deepEqual([run.status, run.total, run.checked, run.passed], ['done', 1, 1, 1])
    assert.equal(run.results[0]!.questionId, id)
    assert.equal(run.startedBy, 'admin')
    assert.equal(run.comparison, null)
    assert.equal(requests.length, 0)
  })

  it('compare au contrôle précédent de même nature, pour les questions inchangées', async () => {
    const [stable, breaks, edited] = [await create(), await create({ question: 'Prêt de livre ?', mustContain: ['21 jours'] }), await create()]
    respond = ({ message }) => [message.includes('Prêt de livre ?') ? '21 jours' : 'Oui']
    assert.equal((await check('full')).passed, 3)
    await check('search')

    respond = () => ['Oui']
    await admin.send('PUT', `/api/quality/questions/${edited}`, { ...fields, question: 'Autre question ?', mustContain: ['absent'] })
    const worse = await check('full')
    assert.deepEqual(worse.comparison, { broken: [breaks], fixed: [] })
    respond = () => ['21 jours']
    assert.deepEqual((await check('full')).comparison, { broken: [], fixed: [breaks] })
    assert.ok(worse.results.some((r) => r.questionId === stable))
    assert.equal((await admin.send('GET', '/api/quality/checks')).json().length, 4)
  })

  it('un seul contrôle à la fois ; l\'arrêt garde les résultats obtenus', async () => {
    await create()
    await create({ question: 'Seconde question ?' })
    const second = Promise.withResolvers<void>()
    const reached = Promise.withResolvers<void>()
    respond = async function* ({ message }) {
      if (message.includes('Seconde')) { reached.resolve(); await second.promise }
      yield 'Oui'
    }
    const { id } = (await start('full')).json()
    const simultaneous = await start('search')
    assert.deepEqual([simultaneous.statusCode, simultaneous.json().error], [409, 'CHECK_RUNNING'])
    await reached.promise
    assert.equal((await admin.send('POST', `/api/quality/checks/${id}/stop`)).statusCode, 204)
    second.resolve()
    const run = await finished(id)
    assert.deepEqual([run.status, run.checked, run.total], ['stopped', 1, 2])
    assert.equal((await admin.send('POST', `/api/quality/checks/${id}/stop`)).json().error, 'UNKNOWN_CHECK')
    assert.equal((await check('search')).status, 'done')
    assert.equal((await read(id)).checked, 1, 'rien ne s\'ajoute après l\'arrêt')
  })

  it('une panne isolée est comptée à part ; trois de suite arrêtent tout', async () => {
    for (let i = 0; i < 5; i++) await create({ question: `Question numéro ${i} ?` })
    respond = ({ message }) => { if (message.includes('numéro 1')) throw new Error('panne'); return ['Oui'] }
    const partial = await check('full')
    assert.deepEqual([partial.status, partial.checked, partial.passed], ['done', 5, 4])
    assert.deepEqual(partial.results[1]!.problems, [{ code: 'error', words: [] }])
    respond = () => { throw new Error('clé refusée') }
    const failed = await check('full')
    assert.deepEqual([failed.status, failed.checked, failed.passed], ['failed', 3, 0])
    assert.deepEqual(failed.comparison, { broken: [], fixed: [] }, 'une panne n\'est pas une baisse de qualité')
  })

  it('un contrôle abandonné par un serveur disparu ne bloque pas les suivants', async () => {
    await create()
    await db.query(`INSERT INTO quality_runs (mode, total, updated_at) VALUES ('full', 9, now() - interval '4 minutes')`)
    assert.equal((await admin.send('GET', '/api/quality/checks')).json()[0].status, 'stopped')
    await db.query(`INSERT INTO quality_runs (mode, total, updated_at) VALUES ('full', 9, now() - interval '4 minutes')`)
    assert.equal((await check('search')).status, 'done')
  })

  it('ne garde que les 50 derniers rapports', async () => {
    await create()
    await db.query(`INSERT INTO quality_runs (mode, status, total, started_at) SELECT 'full', 'done', 0, now() - n * interval '1 day' FROM generate_series(1, 55) n`)
    const latest = await check('search')
    const { rows } = await db.query('SELECT id FROM quality_runs ORDER BY started_at DESC')
    assert.equal(rows.length, 50)
    assert.equal(rows[0].id, latest.id)
  })

  it('l\'arrêt interrompt aussi la réponse en cours, qui serait facturée', async () => {
    await create()
    const reached = Promise.withResolvers<AbortSignal>()
    respond = async function* ({ signal }) { reached.resolve(signal!); await new Promise(() => {}); yield '' }
    const { id } = (await start('full')).json()
    const signal = await reached.promise
    assert.equal(signal.aborted, false)
    assert.equal((await admin.send('POST', `/api/quality/checks/${id}/stop`)).statusCode, 204)
    assert.equal(signal.aborted, true)
    assert.deepEqual([(await read(id)).status, (await read(id)).checked], ['stopped', 0])
  })

  it('un départ manqué n\'enregistre rien et ne bloque pas le suivant', async () => {
    await create()
    await db.query('ALTER TABLE events RENAME TO events_away')
    try {
      assert.equal((await start('search')).statusCode, 500)
    } finally {
      await db.query('ALTER TABLE events_away RENAME TO events')
    }
    assert.equal((await db.query('SELECT 1 FROM quality_runs')).rows.length, 0)
    assert.equal((await check('search')).status, 'done')
  })

  it('un contrôle lancé pendant l\'arrêt du serveur se clôt sans rien demander au modèle', async () => {
    const runner = createQualityRunner({ db, services, assistant, log: app.log })
    await runner.close()
    const { rows: [user] } = await db.query(`SELECT id FROM users WHERE email = 'admin@x.test'`)
    respond = async function* () { await new Promise(() => {}); yield '' }
    const id = await runner.start([reference()], 'full', user.id)
    assert.equal((await finished(id!)).status, 'stopped')
    assert.equal(requests.length, 0)
  })

  it('l\'arrêt du serveur clôt le contrôle en cours sans attendre le modèle', async () => {
    const other = await createTestApp(db, { services })
    const browser = createBrowser(other)
    await browser.login('admin@x.test')
    await create()
    const reached = Promise.withResolvers<void>()
    respond = async function* () { reached.resolve(); await new Promise(() => {}); yield '' }
    const { id } = (await start('full', browser)).json()
    await reached.promise
    await other.close()
    assert.equal((await read(id)).status, 'stopped')
  })
})
