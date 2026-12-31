import { randomUUID } from 'node:crypto'
import { Readable } from 'node:stream'
import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import { recordExchange, rateExchange, type Exchange } from '../db/exchanges.ts'
import { reviewAnswer } from '../generation/guardrails.ts'
import { buildMessage, buildPrompt, chunkLabel, type Prompt } from '../generation/prompt.ts'
import { searchScope } from '../search/hybrid.ts'
import { retrieve } from '../search/retrieve.ts'
import { LOCALES, LocaleSchema, type Locale } from '../locales.ts'
import { ErrorBody } from './schemas.ts'

const UnknownExchange = createError('UNKNOWN_EXCHANGE', 'Unknown exchange', 404)

const Question = Type.Object({
  question: Type.String({ minLength: 3, maxLength: 500 }),
  locale: LocaleSchema,                          // langue de la réponse
  sessionId: Type.Optional(Type.String({ format: 'uuid' })),
  filters: Type.Optional(Type.Object({
    collection: Type.Optional(Type.String({ maxLength: 200 })),
    tags: Type.Optional(Type.Array(Type.String(), { minItems: 1, maxItems: 20 })),
    documentTypes: Type.Optional(Type.Array(Type.String(), { minItems: 1, maxItems: 20 })),
    referenceDate: Type.Optional(Type.String({ format: 'date' })),
  }, { additionalProperties: false })),
}, { additionalProperties: false })

const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`

const questionRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { assistant, services } = app
  const { embeddings, writer } = services
  const prompts = Object.fromEntries(LOCALES.map((l) => [l, buildPrompt(assistant, l)])) as Record<Locale, Prompt>

  /**
   * Répond en flux SSE : sources, text*, replacement?, puis done ou error.
   * Une panne de recherche, avant le flux, donne une erreur HTTP ordinaire.
   */
  app.post('/questions', {
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },        // chaque question coûte un appel au LLM
    schema: { body: Question, response: { 200: Type.Any(), '4xx': ErrorBody, '5xx': ErrorBody } },       // 200 : un flux, pas du JSON
  }, async (req, reply) => {
    const start = performance.now()
    const { question, locale, sessionId, filters } = req.body
    const prompt = prompts[locale]
    const texts = assistant.locales[locale]
    const exchangeId = randomUUID()

    const { candidates, isRelevant } = await retrieve(app.db, services, assistant.search, question, filters)

    /** Une panne du journal ne doit pas gâcher une réponse déjà donnée. */
    async function record(e: Pick<Exchange, 'answer' | 'alerts' | 'tokensIn' | 'tokensOut'>): Promise<string | null> {
      try {
        await recordExchange(app.db, {
          ...e, id: exchangeId, sessionId, locale, question, collection: searchScope(filters?.collection),
          chunkIds: candidates.map((c) => c.id),
          scores: candidates.map((c) => ({ id: c.id, rrf: c.scoreRrf, dense: c.scoreDense, rerank: c.scoreRerank })),
          promptVersion: prompt.version, llmModel: writer.name, embeddingModel: embeddings.name,
          latencyMs: Math.round(performance.now() - start),
        })
        return exchangeId
      } catch (err) {
        req.log.error({ err, exchangeId }, 'Exchange not recorded')
        return null
      }
    }

    // Le visiteur ferme la page : inutile de payer la fin de la réponse
    const abort = new AbortController()
    reply.raw.on('close', () => abort.abort())

    async function* stream(): AsyncGenerator<string> {
      const sources = candidates.map((c, i) => ({
        id: chunkLabel(i), title: c.headingPath, document: c.metadata.title, url: c.metadata.public_url,
      }))
      yield event('sources', sources)

      if (!isRelevant) {
        const answer = texts.messages.outOfScope
        yield event('text', answer)
        yield event('done', { exchangeId: await record({ answer, alerts: ['Out of scope'] }) })
        return
      }

      try {
        let answer = ''
        const draft = writer.write({
          instructions: prompt.instructions, message: buildMessage(question, candidates), signal: abort.signal,
        })
        for await (const piece of draft.text) {
          answer += piece
          yield event('text', piece)
        }
        if (abort.signal.aborted) return
        if (!answer.trim()) throw new Error('Empty answer from the model')

        const { alerts, invalidCitations } = reviewAnswer(answer, sources.map((s) => s.id), texts)
        if (alerts.length) req.log.warn({ exchangeId, alerts }, 'Answer flagged')
        if (invalidCitations.length) yield event('replacement', texts.messages.cautious)
        yield event('done', { exchangeId: await record({ answer, alerts, ...await draft.usage() }) })
      } catch (err) {
        if (abort.signal.aborted) return
        req.log.error({ err, exchangeId }, 'Answer generation failed')
        yield event('error', { code: 'ANSWER_FAILED' })
      }
    }

    return reply
      .header('content-type', 'text/event-stream; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header('x-accel-buffering', 'no')         // sinon Nginx retient le flux
      .send(Readable.from(stream()))
  })

  app.post('/feedback', {
    schema: {
      body: Type.Object({
        exchangeId: Type.String({ format: 'uuid' }),
        value: Type.Union([Type.Literal(1), Type.Literal(-1)]),
        comment: Type.Optional(Type.String({ maxLength: 1000 })),
      }, { additionalProperties: false }),
      response: { 204: Type.Null(), '4xx': ErrorBody },
    },
  }, async (req, reply) => {
    const { exchangeId, value, comment } = req.body
    if (!await rateExchange(app.db, exchangeId, value, comment)) throw new UnknownExchange()
    return reply.code(204).send(null)
  })
}
export default questionRoutes
