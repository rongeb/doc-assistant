import type { FastifyInstance, InjectOptions } from 'fastify'
import type { Pool } from 'pg'
import { createApp, type AppOptions } from '../../src/app.ts'
import { loadAssistant } from '../../src/assistant.ts'
import { hashPassword } from '../../src/auth/passwords.ts'
import type { Role } from '../../src/auth/users.ts'
import { loadConfig } from '../../src/config.ts'
import { fakeServices } from './services.ts'

export const PUBLIC_URL = 'https://docs.test'
export const PASSWORD = 'correct horse battery'
export const env = {
  DATABASE_URL: 'unused', OPENAI_API_KEY: 'unused', LLM_MODEL: 'x', EMBEDDING_MODEL: 'x', PUBLIC_URL, PWNED_PASSWORDS_CHECK: false,
  TRUST_PROXY: '127.0.0.1',
}

const passwordHash = hashPassword(PASSWORD)

export async function createUser(db: Pool, email: string, role: Role = 'contributor'): Promise<string> {
  const { rows: [user] } = await db.query('INSERT INTO users (email, name, role, password_hash) VALUES ($1, $2, $3, $4) RETURNING id',
    [email, email.split('@')[0], role, await passwordHash])
  return user.id
}

export async function createTestApp(db: Pool, options: Partial<AppOptions> = {}, overrides = {}): Promise<FastifyInstance> {
  return createApp({
    config: loadConfig({ ...env, ...overrides }), assistant: await loadAssistant('config/assistant.json'), db,
    services: fakeServices().services, ...options,
  })
}

let address = 0
/** Navigateur minimal : garde ses cookies, envoie l'origine du site, et a sa propre adresse IP. */
export function createBrowser(app: FastifyInstance) {
  const cookies = new Map<string, string>()
  const ip = `10.1.${address >> 8}.${address++ & 255}`
  async function send(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: InjectOptions['payload'], headers: Record<string, string> = {}) {
    const res = await app.inject({
      method, url, payload, cookies: Object.fromEntries(cookies),
      headers: { origin: PUBLIC_URL, 'x-forwarded-for': ip, ...headers },
    })
    for (const c of res.cookies) {
      if (c.value) cookies.set(c.name, c.value)
      else cookies.delete(c.name)
    }
    return res
  }
  return { cookies, send, login: (email: string, password = PASSWORD) => send('POST', '/api/auth/login', { email, password }) }
}
export type Browser = ReturnType<typeof createBrowser>
