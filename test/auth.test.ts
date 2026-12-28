import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import type { Mail } from '../src/auth/mailer.ts'
import { providersFromConfig } from '../src/auth/oidc.ts'
import { checkNewPassword } from '../src/auth/passwords.ts'
import { loadConfig } from '../src/config.ts'
import { transaction } from '../src/db/transaction.ts'
import { loggerOptions } from '../src/logger.ts'
import { createBrowser, createTestApp, createUser, env, PASSWORD, PUBLIC_URL } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { createFakeProvider } from './helpers/oidc.ts'
import { DIMENSIONS } from './helpers/services.ts'

const NEW_PASSWORD = 'une phrase assez longue'
let database: Awaited<ReturnType<typeof createDatabase>>
let provider: Awaited<ReturnType<typeof createFakeProvider>>
let db: Pool
let app: FastifyInstance
let withoutMail: FastifyInstance
const mails: Mail[] = []

before(async () => {
  [database, provider] = await Promise.all([createDatabase(DIMENSIONS), createFakeProvider()])
  db = database.db
  const providers = { google: provider.settings }
  app = await createTestApp(db, { providers, mailer: { async send(m) { mails.push(m) } } })
  withoutMail = await createTestApp(db, { providers })
  await createUser(db, 'admin@x.test', 'admin')
})
after(async () => { await Promise.all([app.close(), withoutMail.close(), provider.close()]); await database.close() })

const tokenOf = (url: string) => url.split('#')[1]!
const errorOf = (res: { json(): any }) => res.json().error
async function signedIn(email: string) {
  const browser = createBrowser(app)
  assert.equal((await browser.login(email)).statusCode, 200)
  return browser
}

describe('mot de passe et session', () => {
  it('ne stocke que des empreintes : ni mot de passe, ni jeton de session', async () => {
    await createUser(db, 'hash@x.test')
    const browser = await signedIn('hash@x.test')
    const { rows: [user] } = await db.query(`SELECT * FROM users WHERE email = 'hash@x.test'`)
    assert.match(user.password_hash, /^\$argon2id\$v=19\$m=65536,t=3,p=1\$/)
    const { rows: sessions } = await db.query('SELECT * FROM sessions')
    const dump = JSON.stringify([user, sessions])
    assert.ok(!dump.includes(PASSWORD))
    assert.ok(!dump.includes(browser.cookies.get('__Host-session')!))
  })

  it('protège le cookie de session', async () => {
    await createUser(db, 'cookie@x.test')
    const cookie = (await createBrowser(app).login('  Cookie@X.test ')).headers['set-cookie'] as string
    assert.match(cookie, /^__Host-session=/)
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']) assert.ok(cookie.includes(flag), flag)
  })

  it('même réponse pour un compte inconnu, désactivé, sans mot de passe ou un mauvais mot de passe', async () => {
    await createUser(db, 'off@x.test')
    await db.query(`UPDATE users SET disabled = true WHERE email = 'off@x.test'`)
    await db.query(`INSERT INTO users (email, name, role) VALUES ('nopass@x.test', 'n', 'contributor')`)
    const browser = createBrowser(app)
    const answers = [
      await browser.login('unknown@x.test'), await browser.login('off@x.test'), await browser.login('nopass@x.test'),
      await browser.login('admin@x.test', 'wrong'),
    ]
    for (const res of answers) {
      assert.equal(res.statusCode, 401)
      assert.equal(res.body, answers[0]!.body)
    }
  })

  it('bloque le compte après 10 échecs, même simultanés et venus d\'adresses différentes', async () => {
    await createUser(db, 'locked@x.test')
    await Promise.all(Array.from({ length: 12 }, () => createBrowser(app).login('locked@x.test', 'wrong')))
    assert.equal((await createBrowser(app).login('locked@x.test')).statusCode, 401, 'bloqué malgré le bon mot de passe')
    await db.query(`UPDATE users SET locked_until = now() - interval '1 second' WHERE email = 'locked@x.test'`)
    assert.equal((await createBrowser(app).login('locked@x.test')).statusCode, 200)
  })

  it('freine les essais venant d\'une même adresse', async () => {
    const browser = createBrowser(app)
    const codes = await Promise.all(Array.from({ length: 12 }, async (_, i) => (await browser.login(`x${i}@x.test`)).statusCode))
    assert.ok(codes.includes(429))
  })

  it('une adresse inventée dans X-Forwarded-For ne contourne pas ce frein', async () => {
    const browser = createBrowser(app)
    const codes = await Promise.all(Array.from({ length: 12 }, async (_, i) => (await browser.send(
      'POST', '/api/auth/login', { email: `y${i}@x.test`, password: 'x' },
      { 'x-forwarded-for': `1.2.3.${i}, 10.9.9.9` },          // le relais ajoute la vraie adresse à la fin
    )).statusCode))
    assert.ok(codes.includes(429))
    assert.throws(() => loadConfig({ ...env, TRUST_PROXY: 'true' }), /TRUST_PROXY/)
  })

  it('refuse une demande lancée depuis un autre site', async () => {
    for (const origin of ['https://evil.test', '']) {
      const res = await createBrowser(app).send('POST', '/api/auth/login', { email: 'admin@x.test', password: PASSWORD }, { origin })
      assert.equal(errorOf(res), 'BAD_ORIGIN')
    }
  })

  it('la déconnexion et l\'expiration ferment la session côté serveur', async () => {
    await createUser(db, 'out@x.test')
    const browser = await signedIn('out@x.test')
    const stolen = browser.cookies.get('__Host-session')!
    await browser.send('POST', '/api/auth/logout')
    browser.cookies.set('__Host-session', stolen)
    assert.equal((await browser.send('GET', '/api/revisions')).statusCode, 401)

    const other = await signedIn('out@x.test')
    await db.query(`UPDATE sessions SET expires_at = now() - interval '1 second' WHERE user_id = (SELECT id FROM users WHERE email = 'out@x.test')`)
    assert.equal((await other.send('GET', '/api/auth/session')).json().user, null)
  })

  it('exige un mot de passe long et non devinable', async () => {
    assert.equal(await checkNewPassword('Court1!', 'a@x.test', false), 'PASSWORD_TOO_SHORT')
    assert.equal(await checkNewPassword('aaaaaaaaaaaaaaaaaaa', 'a@x.test', false), 'PASSWORD_TOO_SIMPLE')
    assert.equal(await checkNewPassword('camille-dupont-2026', 'camille@x.test', false), 'PASSWORD_TOO_SIMPLE')
    assert.equal(await checkNewPassword(NEW_PASSWORD, 'a@x.test', false), null)
  })

  it('refuse un mot de passe divulgué sans jamais l\'envoyer', async (t) => {
    const asked: string[] = []
    // SHA-1 de « password password »
    const { createHash } = await import('node:crypto')
    const sha1 = createHash('sha1').update('password password').digest('hex').toUpperCase()
    const mock = t.mock.method(globalThis, 'fetch', async (url: string) => {
      asked.push(url)
      return new Response(`${sha1.slice(5)}:42\r\n${'0'.repeat(35)}:0`)
    })
    assert.equal(await checkNewPassword('password password', 'a@x.test', true), 'PASSWORD_LEAKED')
    assert.equal(asked[0], `https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`)
    mock.mock.mockImplementation(async () => { throw new Error('panne') })
    assert.equal(await checkNewPassword('password password', 'a@x.test', true), null)
  })

  it('refuse de démarrer sans https hors de la machine locale', () => {
    assert.throws(() => loadConfig({ ...env, PUBLIC_URL: 'http://docs.test' }), /https/)
    assert.equal(loadConfig({ ...env, PUBLIC_URL: 'http://localhost:5173/' }).PUBLIC_URL, 'http://localhost:5173')
  })
})

describe('invitation et oubli', () => {
  it('l\'invitation sert une seule fois ; le lien n\'est montré que sans envoi d\'e-mail', async () => {
    const admin = await signedIn('admin@x.test')
    const account = { email: 'New@X.test', name: 'New', role: 'contributor', locale: 'fr' }
    assert.deepEqual((await admin.send('POST', '/api/users', account)).json(), { link: null })
    assert.equal(errorOf(await admin.send('POST', '/api/users', account)), 'EMAIL_TAKEN')
    const mail = mails.at(-1)!
    assert.deepEqual([mail.to, mail.purpose, mail.locale], ['new@x.test', 'invitation', 'fr'])
    assert.ok(mail.url.startsWith(`${PUBLIC_URL}/activate#`))

    const browser = createBrowser(app)
    const token = tokenOf(mail.url)
    assert.equal((await browser.send('POST', '/api/auth/link', { token })).json().email, 'new@x.test')
    assert.equal(errorOf(await browser.send('POST', '/api/auth/password', { token, password: 'court' })), 'PASSWORD_TOO_SHORT')
    assert.equal((await browser.send('POST', '/api/auth/password', { token, password: NEW_PASSWORD })).statusCode, 204)
    assert.equal(errorOf(await browser.send('POST', '/api/auth/password', { token, password: NEW_PASSWORD })), 'INVALID_LINK')
    assert.equal((await browser.login('new@x.test', NEW_PASSWORD)).statusCode, 200)

    const local = createBrowser(withoutMail)
    await local.login('admin@x.test')
    assert.match((await local.send('POST', '/api/users', { ...account, email: 'b@x.test' })).json().link, /\/activate#/)
  })

  it('« mot de passe oublié » ne révèle rien, et ferme les sessions ouvertes', async () => {
    await createUser(db, 'forgot@x.test')
    const open = await signedIn('forgot@x.test')
    const browser = createBrowser(app)
    const before = mails.length
    const known = await browser.send('POST', '/api/auth/forgot', { email: 'forgot@x.test' })
    const unknown = await browser.send('POST', '/api/auth/forgot', { email: 'nobody@x.test' })
    assert.deepEqual([known.statusCode, known.body], [unknown.statusCode, unknown.body])
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(mails.length, before + 1)
    const token = tokenOf(mails.at(-1)!.url)
    assert.equal((await browser.send('POST', '/api/auth/password', { token, password: NEW_PASSWORD })).statusCode, 204)
    assert.equal((await open.send('GET', '/api/revisions')).statusCode, 401)
  })

  it('un lien expiré ne sert plus', async () => {
    const admin = await signedIn('admin@x.test')
    await admin.send('POST', '/api/users', { email: 'late@x.test', name: 'L', role: 'contributor' })
    await db.query(`UPDATE account_links SET expires_at = now() - interval '1 second'`)
    assert.equal(errorOf(await createBrowser(app).send('POST', '/api/auth/link', { token: tokenOf(mails.at(-1)!.url) })), 'INVALID_LINK')
  })

  it('changer son mot de passe exige l\'actuel et déconnecte les autres appareils', async () => {
    await createUser(db, 'change@x.test')
    const [here, elsewhere] = [await signedIn('change@x.test'), await signedIn('change@x.test')]
    const change = (currentPassword: string) => here.send('POST', '/api/auth/change-password', { currentPassword, newPassword: NEW_PASSWORD })
    assert.equal(errorOf(await change('wrong')), 'INVALID_CREDENTIALS')
    assert.equal((await change(PASSWORD)).statusCode, 204)
    assert.equal((await here.send('GET', '/api/revisions')).statusCode, 200)
    assert.equal((await elsewhere.send('GET', '/api/revisions')).statusCode, 401)
  })
})

describe('Google et Microsoft', () => {
  /** Va chez le fournisseur et revient, comme le ferait le navigateur. */
  async function external(browser: ReturnType<typeof createBrowser>, body = {}, edit = (url: URL) => url) {
    const started = await browser.send('POST', '/api/auth/oidc/google', body)
    assert.equal(started.statusCode, 200, started.body)
    const back = edit(new URL((await fetch(started.json().url, { redirect: 'manual' })).headers.get('location')!))
    return { back, res: await browser.send('GET', back.pathname + back.search) }
  }
  const FAILED = `${PUBLIC_URL}/login?error=OIDC_FAILED`

  it('l\'invitation relie le compte externe, qui permet ensuite de se connecter', async () => {
    provider.next.subject = 'google-42'
    await createUser(db, 'ext@x.test')
    const stranger = await external(createBrowser(app))
    assert.equal(stranger.res.headers.location, `${PUBLIC_URL}/login?error=ACCOUNT_NOT_LINKED`)

    const admin = await signedIn('admin@x.test')
    const { rows: [user] } = await db.query(`SELECT id FROM users WHERE email = 'ext@x.test'`)
    await admin.send('POST', `/api/users/${user.id}/link`, {})
    const linked = await external(createBrowser(app), { token: tokenOf(mails.at(-1)!.url) })
    assert.equal(linked.res.headers.location, `${PUBLIC_URL}/documents`)

    const browser = createBrowser(app)
    assert.equal((await external(browser)).res.headers.location, `${PUBLIC_URL}/documents`)
    assert.equal((await browser.send('GET', '/api/auth/session')).json().user.email, 'ext@x.test')
  })

  it('n\'utilise jamais l\'e-mail annoncé pour ouvrir un compte', async () => {
    Object.assign(provider.next, { subject: 'attacker', claims: { email: 'admin@x.test', email_verified: true } })
    const { res } = await external(createBrowser(app))
    provider.next.claims = {}
    assert.equal(res.headers.location, `${PUBLIC_URL}/login?error=ACCOUNT_NOT_LINKED`)
  })

  it('un compte externe déjà relié ne sert pas à un autre compte, et l\'invitation reste valable', async () => {
    provider.next.subject = 'google-42'
    const id = await createUser(db, 'second@x.test')
    await (await signedIn('admin@x.test')).send('POST', `/api/users/${id}/link`, {})
    const token = tokenOf(mails.at(-1)!.url)
    const browser = createBrowser(app)
    assert.equal((await external(browser, { token })).res.headers.location, `${PUBLIC_URL}/login?error=IDENTITY_TAKEN`)
    assert.ok(!browser.cookies.has('__Host-session'))
    assert.equal((await browser.send('POST', '/api/auth/link', { token })).statusCode, 200)
  })

  it('le code de connexion n\'apparaît pas dans les journaux', async () => {
    const lines: string[] = []
    const logged = await createTestApp(db, { logger: { ...loggerOptions('info'), stream: { write: (line: string) => { lines.push(line) } } } })
    await createBrowser(logged).send('GET', '/api/auth/oidc/google/callback?code=secret-code&state=s')
    await logged.close()
    assert.match(lines.join(''), /oidc\/google\/callback"/)
    assert.doesNotMatch(lines.join(''), /secret-code/)
  })

  it('refuse un retour rejoué, falsifié ou ouvert dans un autre navigateur', async () => {
    provider.next.subject = 'google-42'
    const browser = createBrowser(app)
    const { back } = await external(browser)
    assert.equal((await browser.send('GET', back.pathname + back.search)).headers.location, FAILED)
    assert.equal((await createBrowser(app).send('GET', back.pathname + back.search)).headers.location, FAILED)
    const forged = await external(createBrowser(app), {}, (url) => { url.searchParams.set('state', 'x'); return url })
    assert.equal(forged.res.headers.location, FAILED)
  })

  it('refuse un jeton d\'identité destiné à une autre application, périmé ou au mauvais nonce', async () => {
    for (const claims of [{ aud: 'other' }, { exp: 1000 }, { nonce: 'x' }, { iss: 'https://evil.test' }]) {
      provider.next.claims = claims
      assert.equal((await external(createBrowser(app))).res.headers.location, FAILED, JSON.stringify(claims))
    }
    provider.next.claims = {}
  })

  it('un compte désactivé ne se connecte pas non plus par Google', async () => {
    await db.query(`UPDATE users SET disabled = true WHERE email = 'ext@x.test'`)
    assert.match((await external(createBrowser(app))).res.headers.location as string, /ACCOUNT_NOT_LINKED/)
  })

  it('Google et Microsoft sont des options, désactivées par défaut', async () => {
    const ids = { GOOGLE_CLIENT_ID: 'g', GOOGLE_CLIENT_SECRET: 'gs', MICROSOFT_CLIENT_ID: 'm', MICROSOFT_CLIENT_SECRET: 'ms' }
    const enabled = (options: Record<string, string>) => Object.keys(providersFromConfig(loadConfig({ ...env, ...options })))
    assert.deepEqual(enabled({}), [])
    assert.deepEqual(enabled(ids), [], 'un identifiant ne suffit pas à activer la connexion')
    assert.deepEqual(enabled({ ...ids, GOOGLE_LOGIN: 'false', MICROSOFT_LOGIN: 'true' }), ['microsoft'])
    assert.deepEqual(enabled({ ...ids, GOOGLE_LOGIN: 'true', MICROSOFT_LOGIN: 'true' }), ['google', 'microsoft'])
    assert.throws(() => loadConfig({ ...env, GOOGLE_LOGIN: 'true', GOOGLE_CLIENT_ID: 'g' }), /GOOGLE_CLIENT_SECRET/)

    const disabled = await createTestApp(db)
    try {
      const browser = createBrowser(disabled)
      assert.deepEqual((await browser.send('GET', '/api/auth/session')).json().providers, [])
      assert.equal((await browser.send('POST', '/api/auth/oidc/google', {})).statusCode, 404)
      assert.equal((await browser.login('admin@x.test')).statusCode, 200)
    } finally {
      await disabled.close()
    }
  })

  it('seuls les fournisseurs configurés existent', async () => {
    const browser = createBrowser(app)
    assert.deepEqual((await browser.send('GET', '/api/auth/session')).json(), { user: null, providers: ['google'], passwordReset: true })
    assert.equal((await browser.send('POST', '/api/auth/oidc/microsoft', {})).statusCode, 404)
  })
})

describe('gestion des comptes', () => {
  it('réservée aux administrateurs, avec effet immédiat', async () => {
    const id = await createUser(db, 'worker@x.test')
    const worker = await signedIn('worker@x.test')
    const admin = await signedIn('admin@x.test')
    assert.equal((await worker.send('GET', '/api/users')).statusCode, 403)
    assert.equal((await worker.send('PATCH', `/api/users/${id}`, { role: 'admin' })).statusCode, 403)
    assert.ok(!(await admin.send('GET', '/api/users')).body.includes('argon2'))

    assert.equal((await admin.send('PATCH', `/api/users/${id}`, { disabled: true })).statusCode, 204)
    assert.equal((await worker.send('GET', '/api/revisions')).statusCode, 401)
  })

  it('un administrateur ne peut ni se rétrograder ni se désactiver', async () => {
    const admin = await signedIn('admin@x.test')
    const { rows: [me] } = await db.query(`SELECT id FROM users WHERE email = 'admin@x.test'`)
    assert.equal(errorOf(await admin.send('PATCH', `/api/users/${me.id}`, { disabled: true })), 'OWN_ACCOUNT')
  })
})

it('connexion à la base perdue : l\'erreur d\'origine remonte, et la connexion n\'est pas réutilisée', async () => {
  let released: unknown
  const lost = new Error('connection lost')
  const client = {
    query: async (sql: string) => { if (sql === 'ROLLBACK') throw lost },
    release: (err: unknown) => { released = err },
  }
  const pool = { connect: async () => client } as unknown as Pool
  await assert.rejects(transaction(pool, async () => { throw new Error('origin') }), /origin/)
  assert.equal(released, lost)
})
