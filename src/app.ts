import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify'
import type { Pool } from 'pg'
import type { Assistant } from './assistant.ts'
import { accountUrl } from './auth/links.ts'
import { createMailer, type Mailer } from './auth/mailer.ts'
import { createOidc, providersFromConfig, type OidcProviders, type ProviderSettingsMap } from './auth/oidc.ts'
import type { Config } from './config.ts'
import type { DocumentProcessor } from './ingestion/processor.ts'
import { createPageFetcher, type FetchPage } from './ingestion/web-page.ts'
import auth from './plugins/auth.ts'
import database from './plugins/database.ts'
import errors from './plugins/errors.ts'
import processor from './plugins/processor.ts'
import quality from './plugins/quality.ts'
import retention from './plugins/retention.ts'
import security from './plugins/security.ts'
import authRoutes from './routes/auth.ts'
import collectionRoutes from './routes/collections.ts'
import documentRoutes from './routes/documents.ts'
import infoRoutes from './routes/info.ts'
import qualityRoutes from './routes/quality.ts'
import questionRoutes from './routes/questions.ts'
import revisionRoutes from './routes/revisions.ts'
import userRoutes from './routes/users.ts'
import { createServices, type Services } from './services/index.ts'

declare module 'fastify' {
  interface FastifyInstance {
    config: Config
    assistant: Assistant
    services: Services
    oidc: OidcProviders
    mailer: Mailer | null
    fetchPage: FetchPage
    accountUrl: (token: string) => string
  }
}

export interface AppOptions {
  config: Config
  assistant: Assistant
  /** Remplacés dans les tests. */
  db?: Pool
  services?: Services
  providers?: ProviderSettingsMap
  mailer?: Mailer
  fetchPage?: FetchPage
  processor?: DocumentProcessor
  logger?: FastifyServerOptions['logger']
}

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const { config, assistant, db, services, logger = false } = options
  const app = Fastify({ logger, trustProxy: config.TRUST_PROXY || false })
  app.decorate('config', config)
  app.decorate('assistant', assistant)
  app.decorate('services', services ??
    createServices(config, (err) => app.log.warn({ err }, 'Reranker unavailable: keeping the search order')))
  app.decorate('oidc', createOidc(options.providers ?? providersFromConfig(config), config.PUBLIC_URL))
  app.decorate('mailer', options.mailer ?? createMailer(config.SMTP_URL, config.MAIL_FROM))
  app.decorate('fetchPage', options.fetchPage ?? createPageFetcher())
  app.decorate('accountUrl', (token: string) => accountUrl(config.PUBLIC_URL, token))

  await app.register(errors)
  await app.register(security)
  await app.register(database, { db })
  await app.register(processor, { processor: options.processor })
  await app.register(auth)
  await app.register(quality)
  await app.register(retention)

  await app.register(infoRoutes, { prefix: '/api' })
  await app.register(questionRoutes, { prefix: '/api' })
  await app.register(authRoutes, { prefix: '/api/auth' })
  await app.register(userRoutes, { prefix: '/api/users' })
  await app.register(revisionRoutes, { prefix: '/api/revisions' })
  await app.register(documentRoutes, { prefix: '/api/documents' })
  await app.register(collectionRoutes, { prefix: '/api/collections' })
  await app.register(qualityRoutes, { prefix: '/api/quality' })
  return app
}
