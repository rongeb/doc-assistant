import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import rateLimit from '@fastify/rate-limit'
import fp from 'fastify-plugin'

export default fp(async function security(app) {
  const origins = app.config.ALLOWED_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
  await app.register(helmet)
  await app.register(cors, { origin: origins.length ? origins : false })
  // Par adresse IP : un identifiant fourni par le navigateur se change à volonté
  await app.register(rateLimit, { max: 100, timeWindow: '1 minute' })
}, { name: 'security', decorators: { fastify: ['config'] } })
