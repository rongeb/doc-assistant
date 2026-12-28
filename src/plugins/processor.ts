import fp from 'fastify-plugin'
import { createProcessor, type DocumentProcessor } from '../ingestion/processor.ts'

declare module 'fastify' {
  interface FastifyInstance { processor: DocumentProcessor }
}

/** `processor` peut être fourni par les tests. */
export default fp<{ processor?: DocumentProcessor }>(async function processor(app, options) {
  const documents = options.processor ?? createProcessor({
    timeoutMs: app.config.CONVERSION_TIMEOUT_SECONDS * 1000,
    onFailure: (err) => app.log.warn({ err }, 'Document processing failed'),
  })
  app.decorate('processor', documents)
  // Sans l'attendre : le serveur répond déjà
  app.addHook('onListen', async () => { void documents.warmUp() })
  app.addHook('onClose', () => documents.close())
}, { name: 'processor', decorators: { fastify: ['config'] } })
