import { glob, readFile } from 'node:fs/promises'
import { readDocument, type CorpusDocument } from './document.ts'

export type CorpusEntry = { path: string } & ({ document: CorpusDocument } | { error: string })

/** Parcourt le corpus ; un fichier illisible n'interrompt pas les autres. */
export async function* walkCorpus(folder = 'corpus'): AsyncGenerator<CorpusEntry> {
  const seen = new Map<string, string>()
  for await (const path of glob(`${folder}/**/*.md`)) {
    try {
      const document = readDocument(await readFile(path, 'utf8'))
      const other = seen.get(document.meta.id)
      if (other) throw new Error(`Identifier "${document.meta.id}" already used by ${other}`)
      seen.set(document.meta.id, path)
      yield { path, document }
    } catch (e) {
      yield { path, error: (e as Error).message }
    }
  }
}
