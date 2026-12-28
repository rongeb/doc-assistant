import type { Chunk, ChunkedMeta } from './chunking.ts'
import { convertFile, convertPage, type Draft } from './convert.ts'

export type Task =
  | { kind: 'file'; content: Uint8Array; name: string }
  | { kind: 'page'; html: string; address: string }
  | { kind: 'chunks'; markdown: string; meta: ChunkedMeta }

/** Une erreur perd son code en changeant de processus : on n'en transmet que l'utile. */
export type Outcome = { value: Draft | Chunk[] } | { error: { code?: string; message: string } }

async function execute(task: Task): Promise<Draft | Chunk[]> {
  // Lent à charger, et inutile pour une conversion
  if (task.kind === 'chunks') return (await import('./chunking.ts')).chunkDocument(task.markdown, task.meta)
  if (task.kind === 'page') return convertPage(task.html, task.address)
  const { buffer, byteOffset, byteLength } = task.content
  return convertFile(Buffer.from(buffer, byteOffset, byteLength), task.name)
}

async function attempt(task: Task): Promise<Outcome> {
  try {
    return { value: await execute(task) }
  } catch (err) {
    const { code, message } = err as { code?: unknown; message?: unknown }
    return { error: { code: typeof code === 'string' ? code : undefined, message: String(message) } }
  }
}

// Lancé par processor.ts dans un processus à part, qui traite un document à la fois
process.on('message', async (task: Task) => { process.send!(await attempt(task)) })
process.send!('ready')
