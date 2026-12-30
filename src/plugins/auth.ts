import cookie from '@fastify/cookie'
import createError from '@fastify/error'
import type { FastifyReply, FastifyRequest } from 'fastify'
import fp from 'fastify-plugin'
import { findSessionUser, SESSION_HOURS, type Role, type SessionUser } from '../auth/users.ts'

const Unauthenticated = createError('UNAUTHENTICATED', 'Sign in required', 401)
const Forbidden = createError('FORBIDDEN', 'Not allowed', 403)
const BadOrigin = createError('BAD_ORIGIN', 'Request from another site', 403)

declare module 'fastify' {
  interface FastifyRequest { user: SessionUser | null }
  interface FastifyInstance {
    /** À poser en onRequest : refuse toute écriture lancée depuis un autre site (CSRF). */
    checkOrigin: (req: FastifyRequest) => Promise<void>
    requireRole: (...roles: Role[]) => (req: FastifyRequest) => Promise<void>
    sessionToken: (req: FastifyRequest) => string | undefined
    setSessionCookie: (reply: FastifyReply, token: string) => void
    clearSessionCookie: (reply: FastifyReply) => void
  }
}

export default fp(async function auth(app) {
  await app.register(cookie)
  const secure = app.config.PUBLIC_URL.startsWith('https:')
  // __Host- : le navigateur garantit que le cookie vient de ce site exact, en https
  const name = secure ? '__Host-session' : 'session'
  // strict : la page elle-même est publique, seuls les appels lancés par ce site ont besoin du cookie
  const options = { path: '/', httpOnly: true, secure, sameSite: 'strict' } as const

  app.decorateRequest('user', null)
  app.decorate('sessionToken', (req: FastifyRequest) => req.cookies[name])
  app.decorate('setSessionCookie', (reply: FastifyReply, token: string) => {
    reply.setCookie(name, token, { ...options, maxAge: SESSION_HOURS * 3600 })
  })
  app.decorate('clearSessionCookie', (reply: FastifyReply) => { reply.clearCookie(name, options) })

  app.decorate('checkOrigin', async (req: FastifyRequest) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== app.config.PUBLIC_URL) throw new BadOrigin()
  })
  app.decorate('requireRole', (...roles: Role[]) => async (req: FastifyRequest) => {
    // Déjà lu si la route ajoute un rôle à celui de son groupe
    if (!req.user) {
      const token = app.sessionToken(req)
      req.user = token ? await findSessionUser(app.db, token) : null
    }
    if (!req.user) throw new Unauthenticated()
    if (!roles.includes(req.user.role)) throw new Forbidden()
  })
}, { name: 'auth', decorators: { fastify: ['config', 'db'] } })
