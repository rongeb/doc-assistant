import fp from 'fastify-plugin'
import { createQualityRunner, type QualityRunner } from '../quality/runner.ts'

declare module 'fastify' {
  interface FastifyInstance { quality: QualityRunner }
}

/** Contrôles qualité en arrière-plan ; ils s'arrêtent avec le serveur, avant la base de données. */
export default fp(async function quality(app) {
  const { db, services, assistant, log } = app
  const runner = createQualityRunner({ db, services, assistant, log })
  app.decorate('quality', runner)
  app.addHook('onClose', () => runner.close())
}, { name: 'quality', dependencies: ['database'], decorators: { fastify: ['services', 'assistant'] } })
