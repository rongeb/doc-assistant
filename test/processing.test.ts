import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { TooComplex } from '../src/ingestion/errors.ts'
import { createProcessor } from '../src/ingestion/processor.ts'
import { hybridSearch } from '../src/search/hybrid.ts'
import { createBrowser, createTestApp, createUser, type Browser } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { createTrap } from './helpers/files.ts'
import { DIMENSIONS, fakeServices } from './helpers/services.ts'

const PAGE = Buffer.from('<h1>Aide</h1><p>Ouvert 6 jours.</p>')

describe('documents longs, dans le serveur', async () => {
  const database = await createDatabase(DIMENSIONS)
  const { db } = database
  await createUser(db, 'admin@x.test', 'admin')
  after(() => database.close())

  async function start(options: Parameters<typeof createTestApp>[1] = {}, overrides = {}) {
    const app = await createTestApp(db, options, overrides)
    const admin = createBrowser(app)
    await admin.login('admin@x.test')
    return { app, admin }
  }
  function upload(browser: Browser, content: Buffer, query = '') {
    const body = new FormData()
    body.append('file', new Blob([new Uint8Array(content)]), 'horaires.html')
    return browser.send('POST', `/api/revisions${query}`, body as never)
  }

  it('répond aux autres pendant qu\'un document piégé est traité, puis n\'enregistre rien', async (t) => {
    const { app, admin } = await start({}, { CONVERSION_TIMEOUT_SECONDS: 2 })
    t.after(() => app.close())
    let done = false
    const trapped = upload(admin, createTrap()).finally(() => { done = true })
    let slowest = 0
    let answers = 0
    while (!done) {
      const asked = performance.now()
      assert.equal((await app.inject('/api/health')).statusCode, 200)
      slowest = Math.max(slowest, performance.now() - asked)
      answers++
      await new Promise((resolve) => { setTimeout(resolve, 20) })
    }
    assert.ok(answers > 20, `${answers} réponses pendant le traitement`)
    assert.ok(slowest < 1000, `réponse la plus lente : ${Math.round(slowest)} ms`)
    const res = await trapped
    assert.equal(res.statusCode, 422)
    assert.equal(res.json().error, 'TOO_COMPLEX')
    assert.deepEqual((await admin.send('GET', '/api/revisions')).json(), [])
  })

  it('une page importée par son lien suit la même règle', async (t) => {
    const { app, admin } = await start({
      fetchPage: async (url) => ({ url, html: createTrap().toString(), content: createTrap() }),
    }, { CONVERSION_TIMEOUT_SECONDS: 1 })
    t.after(() => app.close())
    const res = await admin.send('POST', '/api/revisions/from-url', { url: 'https://exemple.fr/' })
    assert.equal(res.json().error, 'TOO_COMPLEX')
  })

  it('un découpage trop long ne publie rien, et l\'on peut réessayer', async (t) => {
    const real = createProcessor({ timeoutMs: 20_000 })
    let blocked = false
    const { services } = fakeServices()
    const { app, admin } = await start({
      services,
      processor: { ...real, chunk: async (...args) => { if (blocked) throw new TooComplex(); return real.chunk(...args) } },
    })
    t.after(() => app.close())
    const publish = async (text: string, query = '') => {
      const { id } = (await upload(admin, Buffer.from(`<h1>Horaires</h1><p>${text}</p>`), query)).json()
      await admin.send('POST', `/api/revisions/${id}/submit`, { lockVersion: 1 })
      return () => admin.send('POST', `/api/revisions/${id}/approve`, { lockVersion: 2 })
    }
    const inService = async () => (await hybridSearch(db, services.embeddings, 'Horaires')).map((c) => c.content).join()

    assert.equal((await (await publish('Ouvert le lundi.'))()).statusCode, 204)
    const approve = await publish('Ouvert le mardi.', '?documentId=horaires')
    blocked = true
    const refused = await approve()
    assert.equal(refused.statusCode, 422)
    assert.equal(refused.json().error, 'TOO_COMPLEX')
    assert.match(await inService(), /lundi/)
    blocked = false
    assert.equal((await approve()).statusCode, 204)
    assert.match(await inService(), /mardi/)
  })

  it('serveur occupé : 503, avec un code que l\'interface sait traduire', async (t) => {
    const processor = createProcessor({ timeoutMs: 1000, workers: 0, maxWaiting: 0 })
    const { app, admin } = await start({ processor })
    t.after(() => app.close())
    const res = await upload(admin, PAGE)
    assert.equal(res.statusCode, 503)
    assert.equal(res.json().error, 'SERVER_BUSY')
  })
})
