import type { FastifyError } from 'fastify'
import fp from 'fastify-plugin'

export default fp(async function errors(app) {
  app.setErrorHandler((error: FastifyError & { params?: Record<string, number> }, req, reply) => {
    const statusCode = error.statusCode ?? 500
    if (statusCode >= 500) req.log.error({ err: error }, 'Internal error')
    return reply.code(statusCode).send({
      statusCode,
      error: error.code ?? 'ERROR',
      message: statusCode >= 500 ? 'Internal error' : error.message,      // le détail reste dans les journaux
      ...(statusCode < 500 && error.params && { params: error.params }),
    })
  })
  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ statusCode: 404, error: 'NOT_FOUND', message: `${req.method} ${req.url} does not exist` }))
}, { name: 'errors' })
