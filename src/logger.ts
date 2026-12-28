import type { FastifyRequest } from 'fastify'

/** Journal des requêtes sans la partie après « ? » : au retour de Google ou Microsoft, elle contient le code de connexion. */
export const loggerOptions = (level: string) => ({
  level,
  serializers: {
    req: (req: FastifyRequest) => ({ method: req.method, url: req.url.split('?')[0], host: req.host, remoteAddress: req.ip }),
  },
})
