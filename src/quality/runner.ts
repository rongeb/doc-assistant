import type { FastifyBaseLogger } from 'fastify'
import { recordEvent } from '../db/events.ts'
import { addResult, closeStaleRuns, createRun, finishRun } from '../db/quality.ts'
import { transaction } from '../db/transaction.ts'
import { evaluateQuestion, failedResult, type Dependencies, type Mode, type ReferenceQuestion, type Result } from './evaluate.ts'

/** Au-delà, la question est comptée en panne. Doit rester sous le délai de `closeStaleRuns`. */
const QUESTION_TIMEOUT_MS = 90_000
/** Clé refusée, quota épuisé : inutile d'essayer toutes les questions. */
const MAX_FAILURES_IN_A_ROW = 3

export interface QualityRunner {
  /** Null si un contrôle est déjà en cours. */
  start(questions: ReferenceQuestion[], mode: Mode, userId: string): Promise<string | null>
  /** Interrompt aussi la réponse en cours de rédaction. Faux si ce contrôle n'était plus en cours. */
  stop(id: string): Promise<boolean>
  close(): Promise<void>
}

/** Lance les contrôles en arrière-plan : la page peut être fermée entre-temps. */
export function createQualityRunner(dependencies: Dependencies & { log: Pick<FastifyBaseLogger, 'error'> }): QualityRunner {
  const { db, log } = dependencies
  const closing = new AbortController()
  /** Contrôles menés par ce serveur, jusqu'à leur dernière écriture en base. */
  const active = new Map<string, { controller: AbortController; finished: Promise<void> }>()

  async function evaluate(question: ReferenceQuestion, mode: Mode, stopped: AbortSignal): Promise<Result> {
    const signal = AbortSignal.any([stopped, AbortSignal.timeout(QUESTION_TIMEOUT_MS)])
    const { promise: aborted, reject } = Promise.withResolvers<never>()
    const abort = () => reject(signal.reason)
    try {
      signal.throwIfAborted()                    // un signal déjà déclenché ne préviendrait plus
      signal.addEventListener('abort', abort)
      return await Promise.race([evaluateQuestion(dependencies, question, mode, signal), aborted])
    } catch (err) {
      if (!stopped.aborted) log.error({ err, question: question.id }, 'Quality check: question not evaluated')
      return failedResult(question)
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }

  /** Contrôle les questions une à une et renvoie l'état final. */
  async function checkAll(id: string, questions: ReferenceQuestion[], mode: Mode, stopped: AbortSignal): Promise<'done' | 'stopped' | 'failed'> {
    let failures = 0
    for (const question of questions) {
      const result = await evaluate(question, mode, stopped)
      // arrêt demandé ici, ou sur un autre serveur
      if (stopped.aborted || !await addResult(db, id, result)) return 'stopped'
      failures = result.problems.some((p) => p.code === 'error') ? failures + 1 : 0
      if (failures === MAX_FAILURES_IN_A_ROW) return 'failed'
    }
    return 'done'
  }

  async function execute(id: string, questions: ReferenceQuestion[], mode: Mode, stopped: AbortSignal) {
    try {
      await finishRun(db, id, await checkAll(id, questions, mode, stopped))
    } catch (err) {
      // base injoignable : le contrôle sera clos plus tard par closeStaleRuns
      log.error({ err, run: id }, 'Quality check interrupted')
    } finally {
      active.delete(id)
    }
  }

  return {
    async start(questions, mode, userId) {
      await closeStaleRuns(db)
      // Tout ou rien : un contrôle enregistré à moitié bloquerait les suivants
      const id = await transaction(db, async (client) => {
        const created = await createRun(client, mode, questions.length, userId)
        if (created) await recordEvent(client, userId, 'quality_check_started', created, { mode, questions: questions.length })
        return created
      })
      if (!id) return null
      const controller = new AbortController()
      active.set(id, { controller, finished: execute(id, questions, mode, AbortSignal.any([closing.signal, controller.signal])) })
      return id
    },
    async stop(id) {
      const stopped = await finishRun(db, id, 'stopped')
      active.get(id)?.controller.abort()
      return stopped
    },
    async close() {
      closing.abort()
      await Promise.all([...active.values()].map((run) => run.finished))
    },
  }
}
