import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it, type TestContext } from 'node:test'
import type { Pool } from 'pg'
import { nextCleanup } from '../src/plugins/retention.ts'
import { createTestApp } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { DIMENSIONS } from './helpers/services.ts'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const at = (iso: string) => Date.parse(`${iso}Z`)
const settle = () => new Promise((resolve) => { setImmediate(resolve) })

describe('prochain passage', () => {
  const next = (now: number, every: number, time: string) => new Date(nextCleanup(now, every, time)).toISOString().slice(0, 16)

  it('le jour même si l\'heure n\'est pas passée, sinon le lendemain', () => {
    assert.equal(next(at('2026-12-31T00:59:59'), 1, '01:00'), '2026-12-31T01:00')
    assert.equal(next(at('2026-12-31T01:00:00'), 1, '01:00'), '2027-01-01T01:00')
    assert.equal(next(at('2026-12-31T12:00:00'), 1, '23:30'), '2026-12-31T23:30')
  })

  it('tous les 7 jours, au même rythme quel que soit le jour du démarrage', () => {
    const first = nextCleanup(at('2026-12-30T12:00:00'), 7, '01:00')
    const following = Array.from({ length: 7 }, (_, day) => nextCleanup(first + day * DAY_MS, 7, '01:00') - first)
    assert.deepEqual(following, Array(7).fill(7 * DAY_MS))
  })
})

describe('questions supprimées', () => {
  let database: Awaited<ReturnType<typeof createDatabase>>
  let db: Pool
  before(async () => { database = await createDatabase(DIMENSIONS); db = database.db })
  after(() => database.close())
  beforeEach(async () => { await db.query('DELETE FROM exchanges') })

  /** Démarre puis arrête le serveur, qui attend la fin de la suppression en cours. */
  async function restart(days: number): Promise<string[]> {
    for (const [question, daysAgo] of [['ancienne', 31], ['récente', 29]] as const) {
      await db.query(
        `INSERT INTO exchanges (id, locale, question, chunk_ids, answer, prompt_version, llm_model, embedding_model, latency_ms, created_at)
         VALUES (gen_random_uuid(), 'fr', $1, '{}', 'x', 'x', 'x', 'x', 1, now() - $2 * interval '1 day')`, [question, daysAgo])
    }
    const app = await createTestApp(db, {}, { QUESTION_RETENTION_DAYS: days })
    await app.listen({ port: 0 })
    await app.close()
    return (await db.query('SELECT question FROM exchanges ORDER BY created_at')).rows.map((r) => r.question)
  }

  it('au démarrage, celles qui dépassent la durée, sans toucher aux questions de référence', async () => {
    await db.query(`INSERT INTO reference_questions (locale, question, expected_passages, created_at) VALUES ('fr', 'Référence', '{}', now() - interval '1 year')`)
    assert.deepEqual(await restart(30), ['récente'])
    assert.equal((await db.query('SELECT 1 FROM reference_questions')).rows.length, 1)
  })

  it('0 : aucune', async () => {
    assert.deepEqual(await restart(0), ['ancienne', 'récente'])
  })
})

// Sans vraie base : celle des tests a ses propres minuteries, que l'horloge simulée mélangerait avec celle du serveur
describe('calendrier du serveur', () => {
  const NOW = at('2026-12-30T22:00:00')

  async function start(t: TestContext, settings = {}, fail = () => false) {
    const cleanups: string[] = []
    const db = {
      async query(sql: string) {
        if (!sql.includes('DELETE FROM exchanges')) return { rows: [] }
        cleanups.push(new Date().toISOString().slice(0, 16))
        if (fail()) throw new Error('coupure')
        return { rows: [{ count: 0 }] }
      },
    } as unknown as Pool
    const app = await createTestApp(db, {}, settings)
    t.after(() => app.close())
    await app.ready()                    // Fastify a lui aussi des minuteries au démarrage
    t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW })
    await app.listen({ port: 0 })
    await settle()
    /** Jour par jour, comme une vraie horloge. */
    async function advance(ms: number) {
      for (let left = ms; left > 0; left -= DAY_MS) {
        t.mock.timers.tick(Math.min(left, DAY_MS))
        await settle()
      }
    }
    return { app, cleanups, advance }
  }

  it('au démarrage, puis chaque jour à 01:00 UTC, pas avant', async (t) => {
    const { cleanups, advance } = await start(t)
    await advance(3 * HOUR_MS - 1)
    assert.deepEqual(cleanups, ['2026-12-30T22:00'])
    await advance(1)
    await advance(2 * DAY_MS)
    assert.deepEqual(cleanups.slice(1), ['2026-12-31T01:00', '2027-01-01T01:00', '2027-01-02T01:00'])
  })

  it('tous les 31 jours à l\'heure choisie, bien au-delà d\'une minuterie', async (t) => {
    const { cleanups, advance } = await start(t, { QUESTION_CLEANUP_EVERY_DAYS: 31, QUESTION_CLEANUP_TIME_UTC: '04:30' })
    const first = nextCleanup(NOW, 31, '04:30')
    await advance(first - NOW - 1)
    assert.equal(cleanups.length, 1)
    await advance(1)
    await advance(31 * DAY_MS - 1)
    assert.equal(cleanups.length, 2)
    await advance(1)
    assert.deepEqual(cleanups.slice(1), [first, first + 31 * DAY_MS].map((time) => new Date(time).toISOString().slice(0, 16)))
  })

  it('une panne n\'arrête rien : nouvel essai au passage suivant', async (t) => {
    let failures = 1
    const { app, cleanups, advance } = await start(t, {}, () => failures-- > 0)
    assert.equal((await app.inject('/api/health')).statusCode, 200)
    await advance(3 * HOUR_MS)
    assert.equal(cleanups.length, 2)
  })

  it('plus rien une fois le serveur arrêté', async (t) => {
    const { app, cleanups, advance } = await start(t)
    await app.close()
    await advance(3 * DAY_MS)
    assert.equal(cleanups.length, 1)
  })
})
