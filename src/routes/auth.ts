import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import type { FastifyReply } from 'fastify'
import { Type } from 'typebox'
import { checkNewPassword, hashPassword, PASSWORD_MAX, type PasswordProblem } from '../auth/passwords.ts'
import type { ProviderName } from '../auth/oidc.ts'
import { createToken, hashToken } from '../auth/tokens.ts'
import {
  checkCredentials, consumeAccountLink, createAccountLink, createSession, deleteSession, findAccountLink,
  findSessionUser, normalizeEmail, setAutoApprove, setPassword,
} from '../auth/users.ts'
import { recordEvent } from '../db/events.ts'
import { transaction } from '../db/transaction.ts'
import { LocaleSchema } from '../locales.ts'
import { ErrorBody, SessionUserBody } from './schemas.ts'

const InvalidCredentials = createError('INVALID_CREDENTIALS', 'Wrong email or password, or too many attempts', 401)
const InvalidLink = createError('INVALID_LINK', 'Link expired or already used', 410)
const IdentityTaken = createError('IDENTITY_TAKEN', 'External account already linked to another account', 409)
const UnknownProvider = createError('UNKNOWN_PROVIDER', 'Sign-in method not available', 404)
const PASSWORD_ERRORS = {
  PASSWORD_TOO_SHORT: createError('PASSWORD_TOO_SHORT', 'Password too short', 422),
  PASSWORD_TOO_SIMPLE: createError('PASSWORD_TOO_SIMPLE', 'Password too easy to guess', 422),
  PASSWORD_LEAKED: createError('PASSWORD_LEAKED', 'Password found in a known data leak', 422),
} satisfies Record<PasswordProblem, unknown>

const Email = Type.String({ minLength: 3, maxLength: 254 })
const Password = Type.String({ minLength: 1, maxLength: PASSWORD_MAX })
const Token = Type.String({ minLength: 20, maxLength: 100 })
const Provider = Type.Object({ provider: Type.Union([Type.Literal('google'), Type.Literal('microsoft')]) })
const NoContent = { 204: Type.Null(), '4xx': ErrorBody }

const FLOW_MINUTES = 10

const authRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db, oidc, mailer, config } = app
  // Le retour de Google ou Microsoft arrive d'un autre site : ce cookie prouve que la connexion a commencé dans ce navigateur
  const flowCookie = { path: '/api/auth/oidc', httpOnly: true, secure: config.PUBLIC_URL.startsWith('https:'), sameSite: 'lax' } as const

  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })
  // Frein par adresse IP, en plus du blocage par compte
  const slow = { rateLimit: { max: 10, timeWindow: '1 minute' } }

  async function acceptPassword(password: string, email: string): Promise<string> {
    const problem = await checkNewPassword(password, email, config.PWNED_PASSWORDS_CHECK)
    if (problem) throw new PASSWORD_ERRORS[problem]()
    return hashPassword(password)
  }

  async function signIn(reply: FastifyReply, userId: string, method: string) {
    app.setSessionCookie(reply, await createSession(db, userId))
    await recordEvent(db, userId, 'login', userId, { method })
  }

  app.get('/session', {
    schema: {
      response: {
        200: Type.Object({
          user: Type.Union([SessionUserBody, Type.Null()]),
          providers: Type.Array(Type.String()),
          passwordReset: Type.Boolean(),
        }),
      },
    },
  }, async (req) => {
    const token = app.sessionToken(req)
    return { user: token ? await findSessionUser(db, token) : null, providers: oidc.names, passwordReset: mailer !== null }
  })

  app.post('/login', {
    config: slow,
    schema: { body: Type.Object({ email: Email, password: Password }), response: { 200: SessionUserBody, '4xx': ErrorBody } },
  }, async (req, reply) => {
    const user = await checkCredentials(db, req.body.email, req.body.password)
    if (!user) {
      await recordEvent(db, null, 'login_failed', normalizeEmail(req.body.email), { ip: req.ip })
      throw new InvalidCredentials()
    }
    await signIn(reply, user.id, 'password')
    return user
  })

  app.post('/logout', { schema: { response: NoContent } }, async (req, reply) => {
    const token = app.sessionToken(req)
    if (token) await deleteSession(db, token)
    app.clearSessionCookie(reply)
    return reply.code(204).send(null)
  })

  /** Même réponse, sans attendre l'envoi, que le compte existe ou non. */
  app.post('/forgot', {
    config: slow,
    schema: { body: Type.Object({ email: Email, locale: LocaleSchema }), response: NoContent },
  }, async (req, reply) => {
    const { email, locale } = req.body
    if (mailer) {
      const send = async () => {
        const { rows: [user] } = await db.query('SELECT id, email FROM users WHERE email = $1 AND NOT disabled', [normalizeEmail(email)])
        if (!user) return
        const url = app.accountUrl(await createAccountLink(db, user.id, 'reset'))
        await mailer.send({ to: user.email, purpose: 'reset', locale, url })
      }
      send().catch((err: unknown) => req.log.error({ err }, 'Reset email not sent'))
    }
    return reply.code(204).send(null)
  })

  /** Le jeton passe dans le corps : dans une adresse, il finirait dans les journaux. */
  app.post('/link', {
    config: slow,
    schema: {
      body: Type.Object({ token: Token }),
      response: { 200: Type.Object({ email: Type.String(), purpose: Type.String() }), '4xx': ErrorBody },
    },
  }, async (req) => {
    const link = await findAccountLink(db, hashToken(req.body.token))
    if (!link) throw new InvalidLink()
    return { email: link.user.email, purpose: link.purpose }
  })

  app.post('/password', {
    config: slow,
    schema: { body: Type.Object({ token: Token, password: Password }), response: NoContent },
  }, async (req, reply) => {
    const tokenHash = hashToken(req.body.token)
    const link = await findAccountLink(db, tokenHash)
    if (!link) throw new InvalidLink()
    const passwordHash = await acceptPassword(req.body.password, link.user.email)
    await transaction(db, async (client) => {
      if (!await consumeAccountLink(client, tokenHash)) throw new InvalidLink()
      await setPassword(client, link.user.id, passwordHash)
      await recordEvent(client, link.user.id, 'password_set', link.user.id, { purpose: link.purpose })
    })
    return reply.code(204).send(null)
  })

  app.post('/change-password', {
    config: slow, onRequest: app.requireRole('contributor', 'admin'),
    schema: { body: Type.Object({ currentPassword: Password, newPassword: Password }), response: NoContent },
  }, async (req, reply) => {
    const user = await checkCredentials(db, req.user!.email, req.body.currentPassword)
    if (!user) throw new InvalidCredentials()
    const passwordHash = await acceptPassword(req.body.newPassword, user.email)
    // D'un bloc : jamais de nouveau mot de passe avec les anciennes sessions encore ouvertes
    await transaction(db, async (client) => {
      await setPassword(client, user.id, passwordHash)
      await recordEvent(client, user.id, 'password_set', user.id, { purpose: 'change' })
    })
    await signIn(reply, user.id, 'password')            // les autres appareils, eux, sont déconnectés
    return reply.code(204).send(null)
  })

  /** Réglage personnel : publier ses propres dépôts sans alerte dès qu'on les soumet. */
  app.put('/auto-approve', {
    onRequest: app.requireRole('admin'),
    schema: { body: Type.Object({ enabled: Type.Boolean() }), response: NoContent },
  }, async (req, reply) => {
    const { enabled } = req.body
    await transaction(db, async (client) => {
      await setAutoApprove(client, req.user!.id, enabled)
      await recordEvent(client, req.user!.id, 'auto_approve_updated', req.user!.id, { enabled })
    })
    return reply.code(204).send(null)
  })

  /** Commence une connexion Google ou Microsoft ; avec `token`, relie en plus ce compte externe au compte invité. */
  app.post('/oidc/:provider', {
    config: slow,
    schema: {
      params: Provider, body: Type.Object({ token: Type.Optional(Token) }),
      response: { 200: Type.Object({ url: Type.String() }), '4xx': ErrorBody },
    },
  }, async (req, reply) => {
    const provider: ProviderName = req.params.provider
    if (!oidc.names.includes(provider)) throw new UnknownProvider()
    const linkHash = req.body.token ? hashToken(req.body.token) : null
    if (linkHash && (await findAccountLink(db, linkHash))?.purpose !== 'invitation') throw new InvalidLink()

    const { url, flow } = await oidc.start(provider)
    const id = createToken()
    await db.query('DELETE FROM oidc_flows WHERE expires_at < now()')
    await db.query(
      `INSERT INTO oidc_flows (token_hash, provider, state, nonce, code_verifier, link_hash, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + make_interval(mins => $7))`,
      [hashToken(id), provider, flow.state, flow.nonce, flow.codeVerifier, linkHash, FLOW_MINUTES])
    reply.setCookie('oidc_flow', id, { ...flowCookie, maxAge: FLOW_MINUTES * 60 })
    return { url }
  })

  app.get('/oidc/:provider/callback', { config: slow, schema: { params: Provider } }, async (req, reply) => {
    const { provider } = req.params
    const fail = (code: string) => reply.redirect(`${config.PUBLIC_URL}/login?error=${code}`)
    const id = req.cookies.oidc_flow
    reply.clearCookie('oidc_flow', flowCookie)
    if (!id) return fail('OIDC_FAILED')

    // Effacé dès sa lecture : un retour ne se rejoue pas
    const { rows: [flow] } = await db.query(
      'DELETE FROM oidc_flows WHERE token_hash = $1 AND provider = $2 AND expires_at > now() RETURNING *', [hashToken(id), provider])
    if (!flow) return fail('OIDC_FAILED')

    let identity
    try {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''
      identity = await oidc.finish(provider, query, { state: flow.state, nonce: flow.nonce, codeVerifier: flow.code_verifier })
    } catch (err) {
      req.log.warn({ err, provider }, 'External sign-in failed')
      return fail('OIDC_FAILED')
    }

    const { issuer, subject } = identity
    if (flow.link_hash) {
      try {
        await transaction(db, async (client) => {
          const link = await findAccountLink(client, flow.link_hash)
          if (!link || !await consumeAccountLink(client, flow.link_hash)) throw new InvalidLink()
          const { rows } = await client.query(
            `INSERT INTO identities (issuer, subject, provider, user_id) VALUES ($1, $2, $3, $4)
             ON CONFLICT DO NOTHING RETURNING user_id`, [issuer, subject, provider, link.user.id])
          if (rows.length) return recordEvent(client, link.user.id, 'identity_linked', link.user.id, { provider })
          const { rows: [owner] } = await client.query('SELECT user_id FROM identities WHERE issuer = $1 AND subject = $2', [issuer, subject])
          if (owner?.user_id !== link.user.id) throw new IdentityTaken()          // annule tout : l'invitation reste valable
        })
      } catch (err) {
        if (err instanceof InvalidLink || err instanceof IdentityTaken) return fail(err.code)
        throw err
      }
    }

    // On ne rapproche JAMAIS par e-mail : chez certains fournisseurs, chacun peut y écrire l'adresse d'un autre
    const { rows: [user] } = await db.query(
      `SELECT u.id FROM identities i JOIN users u ON u.id = i.user_id
       WHERE i.issuer = $1 AND i.subject = $2 AND NOT u.disabled`, [issuer, subject])
    if (!user) return fail('ACCOUNT_NOT_LINKED')
    await signIn(reply, user.id, provider)
    return reply.redirect(`${config.PUBLIC_URL}/documents`)
  })
}
export default authRoutes
