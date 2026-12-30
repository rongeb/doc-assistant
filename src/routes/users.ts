import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { createAccountLink, normalizeEmail, type User } from '../auth/users.ts'
import { recordEvent } from '../db/events.ts'
import { transaction } from '../db/transaction.ts'
import { LocaleSchema, type Locale } from '../locales.ts'
import { ErrorBody, IdParams, RoleSchema, UserBody } from './schemas.ts'

const EmailTaken = createError('EMAIL_TAKEN', 'An account already uses this email', 409)
const UnknownUser = createError('UNKNOWN_USER', 'Unknown account', 404)
const OwnAccount = createError('OWN_ACCOUNT', 'You cannot change your own role or disable yourself', 409)

const Account = Type.Object({
  ...UserBody.properties,
  disabled: Type.Boolean(),
  hasPassword: Type.Boolean(),
  providers: Type.Array(Type.String()),
  lastLoginAt: Type.Union([Type.String(), Type.Null()]),
})
// Le lien n'est renvoyé que s'il n'a pas pu partir par e-mail
const Link = Type.Object({ link: Type.Union([Type.String(), Type.Null()]) })

/** Gestion des comptes, réservée aux administrateurs. */
const userRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db, mailer } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })

  async function invite(user: Pick<User, 'id' | 'email'>, locale: Locale): Promise<string | null> {
    const url = app.accountUrl(await createAccountLink(db, user.id, 'invitation'))
    if (!mailer) return url
    try {
      await mailer.send({ to: user.email, purpose: 'invitation', locale, url })
      return null
    } catch (err) {
      app.log.error({ err }, 'Invitation email not sent')
      return url
    }
  }

  app.get('/', { schema: { response: { 200: Type.Array(Account), '4xx': ErrorBody } } }, async () => {
    const { rows } = await db.query(
      `SELECT id, email, name, role, disabled, password_hash IS NOT NULL AS has_password, last_login_at,
              ARRAY(SELECT provider FROM identities WHERE user_id = users.id ORDER BY provider) AS providers
       FROM users ORDER BY name, email`)
    return rows.map((r) => ({
      id: r.id, email: r.email, name: r.name, role: r.role, disabled: r.disabled, hasPassword: r.has_password,
      providers: r.providers, lastLoginAt: r.last_login_at?.toISOString() ?? null,
    }))
  })

  app.post('/', {
    schema: {
      body: Type.Object({
        email: Type.String({ format: 'email', maxLength: 254 }), name: Type.String({ minLength: 1, maxLength: 100 }),
        role: RoleSchema, locale: LocaleSchema,
      }),
      response: { 201: Link, '4xx': ErrorBody },
    },
  }, async (req, reply) => {
    const { email, name, role, locale } = req.body
    const user = await transaction(db, async (client) => {
      const { rows: [created] } = await client.query(
        'INSERT INTO users (email, name, role) VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING RETURNING id, email',
        [normalizeEmail(email), name.trim(), role])
      if (!created) throw new EmailTaken()
      await recordEvent(client, req.user!.id, 'user_created', created.id, { role })
      return created
    })
    return reply.code(201).send({ link: await invite(user, locale) })
  })

  /** Nouveau lien d'activation : invitation perdue, mot de passe oublié sans e-mail, compte Google ou Microsoft à relier. */
  app.post('/:id/link', {
    schema: { params: IdParams, body: Type.Object({ locale: LocaleSchema }), response: { 200: Link, '4xx': ErrorBody } },
  }, async (req) => {
    const { rows: [user] } = await db.query('SELECT id, email FROM users WHERE id = $1 AND NOT disabled', [req.params.id])
    if (!user) throw new UnknownUser()
    await recordEvent(db, req.user!.id, 'link_created', user.id)
    return { link: await invite(user, req.body.locale) }
  })

  app.patch('/:id', {
    schema: {
      params: IdParams, body: Type.Object({ role: Type.Optional(RoleSchema), disabled: Type.Optional(Type.Boolean()) }),
      response: { 204: Type.Null(), '4xx': ErrorBody },
    },
  }, async (req, reply) => {
    // Interdit sur soi-même : il reste ainsi toujours au moins un administrateur actif
    if (req.params.id === req.user!.id) throw new OwnAccount()
    const { role, disabled } = req.body
    await transaction(db, async (client) => {
      // Deux administrateurs qui se retirent mutuellement : le second doit encore être administrateur au moment d'agir
      const { rows: admins } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND NOT disabled ORDER BY id FOR UPDATE`)
      if (!admins.some((a) => a.id === req.user!.id)) throw new OwnAccount()
      const { rows } = await client.query(
        `UPDATE users SET role = COALESCE($2, role), disabled = COALESCE($3, disabled),
                auto_approve = auto_approve AND COALESCE($2, role) = 'admin' WHERE id = $1 RETURNING id`,
        [req.params.id, role ?? null, disabled ?? null])
      if (!rows.length) throw new UnknownUser()
      await client.query('DELETE FROM sessions WHERE user_id = $1', [req.params.id])
      if (disabled) await client.query('DELETE FROM account_links WHERE user_id = $1', [req.params.id])
      await recordEvent(client, req.user!.id, 'user_updated', req.params.id, { role, disabled })
    })
    return reply.code(204).send(null)
  })
}
export default userRoutes
