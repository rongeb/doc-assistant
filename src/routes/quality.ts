import createError from '@fastify/error'
import type { FastifyPluginAsyncTypebox } from '@fastify/type-provider-typebox'
import { Type } from 'typebox'
import {
  closeStaleRuns, createQuestion, deleteQuestion, findRun, listPassages, listQuestions, listRuns, listVisitorQuestions, RUN_STATUSES,
  updateQuestion,
} from '../db/quality.ts'
import { LocaleSchema } from '../locales.ts'
import { MODES, PROBLEMS } from '../quality/evaluate.ts'
import { ErrorBody, IdParams } from './schemas.ts'

const UnknownQuestion = createError('UNKNOWN_QUESTION', 'Unknown reference question', 404)
const UnknownCheck = createError('UNKNOWN_CHECK', 'Unknown quality check', 404)
const NoQuestions = createError('NO_REFERENCE_QUESTIONS', 'No reference question to check', 409)
const TooManyQuestions = createError('TOO_MANY_REFERENCE_QUESTIONS', 'Limit of reference questions reached', 409)
const CheckRunning = createError('CHECK_RUNNING', 'A quality check is already running', 409)

/** Borne la durée et le coût d'un contrôle complet. */
const MAX_QUESTIONS = 200

/** Null, ou texte vide : tous les thèmes. Null d'abord : sinon il serait converti en texte vide. */
const Collection = Type.Union([Type.Null(), Type.String({ maxLength: 200 })], { default: null })
const Words = Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: 10, default: [] })
const Question = Type.Object({
  locale: LocaleSchema,
  question: Type.String({ minLength: 3, maxLength: 500, pattern: '\\S' }),
  collection: Collection,
  expectedPassages: Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { maxItems: 10 }),   // vide : hors sujet
  mustContain: Words,
  mustNotContain: Words,
}, { additionalProperties: false })
const Passage = { key: Type.String(), title: Type.String(), heading: Type.String() }
const Mode = Type.Enum(MODES)
const Summary = Type.Object({
  id: Type.String(), mode: Mode, status: Type.Enum(RUN_STATUSES), total: Type.Integer(), checked: Type.Integer(), passed: Type.Integer(),
  startedAt: Type.String(), startedBy: Type.Union([Type.String(), Type.Null()]),
})
const Run = Type.Object({
  ...Summary.properties,
  results: Type.Array(Type.Object({
    questionId: Type.String(), locale: LocaleSchema, question: Type.String(), collection: Type.Optional(Collection),
    expectedPassages: Type.Array(Type.String()),
    rank: Type.Union([Type.Integer(), Type.Null()]), provided: Type.Array(Type.Object(Passage)),
    answer: Type.Union([Type.String(), Type.Null()]),
    problems: Type.Array(Type.Object({ code: Type.Enum(PROBLEMS), words: Type.Array(Type.String()) })),
  })),
  comparison: Type.Union([Type.Object({ broken: Type.Array(Type.String()), fixed: Type.Array(Type.String()) }), Type.Null()]),
})
const Created = Type.Object({ id: Type.String() })
const Done = { 204: Type.Null(), '4xx': ErrorBody }

/** Contrôle qualité, réservé aux administrateurs : questions de référence, contrôles et rapports. */
const qualityRoutes: FastifyPluginAsyncTypebox = async (app) => {
  const { db, quality } = app
  app.addHook('onRequest', app.checkOrigin)
  app.addHook('onRequest', app.requireRole('admin'))
  app.addHook('onSend', async (_req, reply) => { reply.header('cache-control', 'no-store') })

  app.get('/questions', { schema: { response: { 200: Type.Array(Type.Object({ id: Type.String(), ...Question.properties })), '4xx': ErrorBody } } },
    async () => listQuestions(db))

  app.post('/questions', { schema: { body: Question, response: { 201: Created, '4xx': ErrorBody } } }, async (req, reply) => {
    const id = await createQuestion(db, req.body, MAX_QUESTIONS)
    if (!id) throw new TooManyQuestions()
    return reply.code(201).send({ id })
  })

  app.put('/questions/:id', { schema: { params: IdParams, body: Question, response: Done } }, async (req, reply) => {
    if (!await updateQuestion(db, req.params.id, req.body)) throw new UnknownQuestion()
    return reply.code(204).send(null)
  })

  app.delete('/questions/:id', { schema: { params: IdParams, response: Done } }, async (req, reply) => {
    if (!await deleteQuestion(db, req.params.id)) throw new UnknownQuestion()
    return reply.code(204).send(null)
  })

  app.get('/passages', { schema: { response: { 200: Type.Array(Type.Object({ ...Passage, documentId: Type.String(), collection: Type.String() })), '4xx': ErrorBody } } },
    async () => listPassages(db))

  app.get('/visitor-questions', {
    schema: {
      response: { 200: Type.Array(Type.Object({ question: Type.String(), locale: LocaleSchema, collection: Collection, badlyRated: Type.Boolean() })), '4xx': ErrorBody },
    },
  }, async () => listVisitorQuestions(db))

  app.get('/checks', { schema: { response: { 200: Type.Array(Summary), '4xx': ErrorBody } } }, async () => {
    await closeStaleRuns(db)
    return listRuns(db)
  })

  app.get('/checks/:id', { schema: { params: IdParams, response: { 200: Run, '4xx': ErrorBody } } }, async (req) => {
    await closeStaleRuns(db)
    const run = await findRun(db, req.params.id)
    if (!run) throw new UnknownCheck()
    return run
  })

  /** Répond aussitôt ; le contrôle avance en arrière-plan. */
  app.post('/checks', {
    schema: { body: Type.Object({ mode: Mode }), response: { 202: Created, '4xx': ErrorBody } },
  }, async (req, reply) => {
    const { mode } = req.body
    // Sans réponse rédigée, rien ne montre qu'une question hors sujet est bien traitée
    const questions = (await listQuestions(db)).filter((q) => mode === 'full' || q.expectedPassages.length)
    if (!questions.length) throw new NoQuestions()
    const id = await quality.start(questions, mode, req.user!.id)
    if (!id) throw new CheckRunning()
    return reply.code(202).send({ id })
  })

  /** Les résultats déjà obtenus restent dans le rapport. */
  app.post('/checks/:id/stop', { schema: { params: IdParams, response: Done } }, async (req, reply) => {
    if (!await quality.stop(req.params.id)) throw new UnknownCheck()
    return reply.code(204).send(null)
  })
}
export default qualityRoutes
