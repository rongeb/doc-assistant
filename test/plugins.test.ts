import assert from 'node:assert/strict'
import { describe, it, type TestContext } from 'node:test'
import createError from '@fastify/error'
import Fastify from 'fastify'
import { loadConfig } from '../src/config.ts'
import errors from '../src/plugins/errors.ts'
import security from '../src/plugins/security.ts'
import { env } from './helpers/app.ts'

describe('configuration', () => {
  const timeout = (value?: unknown) => loadConfig({ ...env, ...(value !== undefined && { CONVERSION_TIMEOUT_SECONDS: value }) }).CONVERSION_TIMEOUT_SECONDS

  it('délai de conversion : 30 secondes par défaut, réglable de 1 à 600', () => {
    assert.equal(timeout(), 30)
    assert.equal(timeout('120'), 120)
    for (const value of ['0', '601', '-5', '1.5', 'longtemps']) assert.throws(() => timeout(value), /CONVERSION_TIMEOUT_SECONDS/, value)
  })

  it('conservation des questions : 90 jours par défaut, 0 pour toujours, jamais par oubli', () => {
    const days = (value?: string) => loadConfig({ ...env, ...(value !== undefined && { QUESTION_RETENTION_DAYS: value }) }).QUESTION_RETENTION_DAYS
    assert.deepEqual([days(), days('30'), days('0')], [90, 30, 0])
    for (const value of ['', '-1', '1.5', '3651', 'toujours']) assert.throws(() => days(value), /QUESTION_RETENTION_DAYS/, value)
  })

  it('suppression des questions : chaque jour à 01:00 UTC par défaut', () => {
    const read = (values = {}) => {
      const { QUESTION_CLEANUP_EVERY_DAYS: every, QUESTION_CLEANUP_TIME_UTC: time } = loadConfig({ ...env, ...values })
      return [every, time]
    }
    assert.deepEqual(read(), [1, '01:00'])
    assert.deepEqual(read({ QUESTION_CLEANUP_EVERY_DAYS: '7', QUESTION_CLEANUP_TIME_UTC: '23:59' }), [7, '23:59'])
    for (const value of ['0', '32', '1.5', '']) assert.throws(() => read({ QUESTION_CLEANUP_EVERY_DAYS: value }), /QUESTION_CLEANUP_EVERY_DAYS/, value)
    for (const value of ['1:00', '24:00', '01:60', '1h', '']) assert.throws(() => read({ QUESTION_CLEANUP_TIME_UTC: value }), /QUESTION_CLEANUP_TIME_UTC/, value)
  })

  it('refuse de démarrer sans les réglages indispensables', () => {
    for (const name of ['DATABASE_URL', 'OPENAI_API_KEY', 'LLM_MODEL', 'EMBEDDING_MODEL']) {
      assert.throws(() => loadConfig({ ...env, [name]: undefined }), new RegExp(name))
    }
    assert.throws(() => loadConfig({ ...env, TRUST_PROXY: 'true' }), /proxy address/)
    assert.throws(() => loadConfig({ ...env, SMTP_URL: 'smtp://x' }), /MAIL_FROM/)
    for (const OPENAI_BASE_URL of ['api.openai.com', 'localhost:1234/v1']) {
      assert.throws(() => loadConfig({ ...env, OPENAI_BASE_URL }), /OPENAI_BASE_URL must be a full address/)
    }
  })
})

describe('erreurs', () => {
  async function createApp(t: TestContext) {
    const app = Fastify()
    t.after(() => app.close())
    await app.register(errors)
    app.get('/panne', async () => { throw new Error('mot de passe de la base : secret') })
    app.get('/occupe', async () => { throw new (createError('SERVER_BUSY', 'détail interne', 503))() })
    app.get('/refus', async () => { throw new (createError('NOPE', 'Refusé', 409))() })
    app.post('/schema', { schema: { body: { type: 'object', required: ['nom'], properties: { nom: { type: 'string' } } } } }, async () => 'ok')
    return app
  }

  it('une panne ne révèle aucun détail', async (t) => {
    const app = await createApp(t)
    const res = await app.inject('/panne')
    assert.equal(res.statusCode, 500)
    assert.deepEqual(res.json(), { statusCode: 500, error: 'ERROR', message: 'Internal error' })
    assert.deepEqual((await app.inject('/occupe')).json(), { statusCode: 503, error: 'SERVER_BUSY', message: 'Internal error' })
  })

  it('un refus garde son code et son explication', async (t) => {
    const app = await createApp(t)
    assert.deepEqual((await app.inject('/refus')).json(), { statusCode: 409, error: 'NOPE', message: 'Refusé' })
    const invalid = await app.inject({ method: 'POST', url: '/schema', payload: {} })
    assert.equal(invalid.statusCode, 400)
    assert.equal(invalid.json().error, 'FST_ERR_VALIDATION')
    const missing = await app.inject('/absente')
    assert.equal(missing.statusCode, 404)
    assert.equal(missing.json().error, 'NOT_FOUND')
  })
})

describe('sécurité', () => {
  async function createApp(t: TestContext, ALLOWED_ORIGINS = '') {
    const app = Fastify()
    t.after(() => app.close())
    app.decorate('config', loadConfig({ ...env, ALLOWED_ORIGINS }))
    await app.register(security)
    app.get('/', async () => 'ok')
    return app
  }
  const allowed = async (app: Awaited<ReturnType<typeof createApp>>, origin: string) =>
    (await app.inject({ url: '/', headers: { origin } })).headers['access-control-allow-origin']

  it('pose les en-têtes de protection', async (t) => {
    const { headers } = await (await createApp(t)).inject('/')
    assert.match(String(headers['content-security-policy']), /default-src 'self'/)
    assert.equal(headers['x-content-type-options'], 'nosniff')
    assert.ok(headers['strict-transport-security'])
  })

  it('seules les origines déclarées peuvent lire les réponses', async (t) => {
    const app = await createApp(t, 'https://a.test, https://b.test')
    assert.equal(await allowed(app, 'https://b.test'), 'https://b.test')
    assert.equal(await allowed(app, 'https://pirate.test'), undefined)
    assert.equal(await allowed(await createApp(t), 'https://a.test'), undefined, 'aucune par défaut')
  })

  it('limite le débit par adresse', async (t) => {
    const app = await createApp(t)
    const from = (remoteAddress: string) => app.inject({ url: '/', remoteAddress })
    const codes = (await Promise.all(Array.from({ length: 101 }, () => from('10.0.0.1')))).map((r) => r.statusCode)
    assert.equal(codes.filter((c) => c === 429).length, 1)
    assert.equal((await from('10.0.0.2')).statusCode, 200)
  })
})
