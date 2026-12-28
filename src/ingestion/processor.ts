import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Chunk, ChunkedMeta } from './chunking.ts'
import type { Draft } from './convert.ts'
import { EmptyFile, ScannedPdf, ServerBusy, TooComplex, UnreadableFile } from './errors.ts'
import type { Outcome, Task } from './worker.ts'

/** Travaux longs sur un document. Ils ne bloquent jamais les autres requêtes. */
export interface DocumentProcessor {
  convertFile(content: Buffer, name: string): Promise<Draft>
  convertPage(html: string, address: string): Promise<Draft>
  chunk(markdown: string, meta: ChunkedMeta): Promise<Chunk[]>
  /** Garde les processus prêts : à froid, un document attendrait quelques secondes de plus. */
  warmUp(): Promise<void>
  close(): Promise<void>
}

interface Options {
  /** Par document, sans compter l'attente : personne ne paie pour celui qui le précède. */
  timeoutMs: number
  memoryMb?: number
  workers?: number
  maxWaiting?: number
  /** Le détail reste dans les journaux : la personne ne voit qu'un code. */
  onFailure?: (error: Error) => void
}

const WORKER = fileURLToPath(new URL('./worker.ts', import.meta.url))
const IDLE_MS = 60_000

/**
 * Des processus et non des « worker threads » : à court de mémoire, un thread peut emporter tout le serveur,
 * même avec `resourceLimits`.
 */
export function createProcessor(
  { timeoutMs, memoryMb = 1024, workers = 2, maxWaiting = 10, onFailure }: Options,
): DocumentProcessor {
  const free = Array.from({ length: workers }, () => createWorker(memoryMb))
  const all = [...free]
  const waiting: PromiseWithResolvers<Worker>[] = []
  let closed = false

  function acquire(): Worker | Promise<Worker> {
    const worker = free.pop()              // le dernier utilisé : il est déjà démarré
    if (worker) return worker
    if (waiting.length >= maxWaiting) throw new ServerBusy()
    const turn = Promise.withResolvers<Worker>()
    waiting.push(turn)
    return turn.promise
  }
  function release(worker: Worker) {
    const next = waiting.shift()
    if (next) next.resolve(worker)
    else free.push(worker)
  }

  async function run(task: Task): Promise<Draft | Chunk[]> {
    const worker = await acquire()
    if (closed) throw new Error('Processor closed')
    let outcome: Outcome
    try {
      outcome = await worker.run(task, timeoutMs)
    } catch (err) {
      onFailure?.(err as Error)
      throw new TooComplex()
    } finally {
      release(worker)
    }
    if ('value' in outcome) return outcome.value
    if (outcome.error.code === 'EMPTY_FILE') throw new EmptyFile()
    if (outcome.error.code === 'SCANNED_PDF') throw new ScannedPdf()
    const failure = new Error(outcome.error.message)
    onFailure?.(failure)
    throw task.kind === 'chunks' ? failure : new UnreadableFile()
  }

  return {
    convertFile: async (content, name) => await run({ kind: 'file', content, name }) as Draft,
    convertPage: async (html, address) => await run({ kind: 'page', html, address }) as Draft,
    chunk: async (markdown, meta) => await run({ kind: 'chunks', markdown, meta }) as Chunk[],
    async warmUp() {
      try {
        await Promise.all(all.map((worker) => worker.warmUp()))
      } catch (err) {
        onFailure?.(err as Error)          // un prochain document réessaiera
      }
    },
    async close() {
      closed = true
      for (const turn of waiting.splice(0)) turn.reject(new Error('Processor closed'))
      await Promise.all(all.map((worker) => worker.close()))
    },
  }
}

type Worker = ReturnType<typeof createWorker>

/** Démarré au premier document, arrêté après une minute sans travail, sauf s'il doit rester prêt. */
function createWorker(memoryMb: number) {
  let child: ChildProcess | null = null
  let ready: Promise<ChildProcess> | null = null
  let idle: NodeJS.Timeout | undefined
  let keepReady = false

  async function start(): Promise<ChildProcess> {
    const started = fork(WORKER, {
      execArgv: [`--max-old-space-size=${memoryMb}`],
      // Un document piégé ne doit pas trouver ici les secrets du serveur ; Windows a besoin de SystemRoot
      env: process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {},
      serialization: 'advanced',           // transmet les fichiers sans les convertir en texte
      stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    })
    child = started
    // Arrêté de l'extérieur pendant une pause : le prochain document en démarrera un autre
    started.once('exit', () => { if (child === started) child = ready = null })
    started.on('error', () => {})          // sans écouteur, un envoi manqué arrêterait le serveur
    await nextMessage(started)
    return started
  }

  async function stop(): Promise<void> {
    clearTimeout(idle)
    const stopping = child
    child = ready = null
    if (!stopping || stopping.exitCode !== null || stopping.signalCode !== null) return
    const { promise, resolve } = Promise.withResolvers<void>()
    stopping.once('exit', () => resolve())
    stopping.kill('SIGKILL')
    await promise
  }

  async function warmUp(): Promise<void> {
    keepReady = true
    await (ready ??= start())
  }

  return {
    warmUp,
    close() {
      keepReady = false
      return stop()
    },
    /** Échoue si le délai est dépassé ou si le processus s'arrête, par exemple faute de mémoire. */
    async run(task: Task, timeoutMs: number): Promise<Outcome> {
      clearTimeout(idle)
      try {
        const running = await (ready ??= start())
        const answer = nextMessage(running, timeoutMs)
        running.send(task)
        const outcome = await answer as Outcome
        if (!keepReady) idle = setTimeout(stop, IDLE_MS).unref()
        return outcome
      } catch (err) {
        await stop()
        if (keepReady) warmUp().catch(() => {})          // un prochain document réessaiera
        throw err
      }
    },
  }
}

function nextMessage(child: ChildProcess, timeoutMs?: number): Promise<unknown> {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>()
  const onExit = (code: number | null, signal: string | null) => reject(new Error(`Worker stopped (${signal ?? code})`))
  const timer = timeoutMs && setTimeout(() => reject(new Error(`Worker stopped after ${timeoutMs} ms`)), timeoutMs)
  child.once('message', resolve).once('exit', onExit).once('error', reject)
  return promise.finally(() => {
    clearTimeout(timer)
    child.off('message', resolve).off('exit', onExit).off('error', reject)
  })
}
