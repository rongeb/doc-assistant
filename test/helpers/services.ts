import type { WriteRequest } from '../../src/services/writer.ts'
import type { Services } from '../../src/services/index.ts'

export const DIMENSIONS = 64

/** Vecteur déterministe : deux textes qui partagent des mots sont proches. */
function embed(text: string): number[] {
  const v = new Array<number>(DIMENSIONS).fill(0.01)
  for (const word of text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) {
    let h = 0
    for (const c of word.slice(0, 5)) h = (h * 31 + c.codePointAt(0)!) % DIMENSIONS
    v[h]! += 1
  }
  return v
}

/** Services sans réseau ; `respond` décide des morceaux renvoyés par le LLM. */
export function fakeServices(respond: (request: WriteRequest) => Iterable<string> | AsyncIterable<string> = () => ['Oui [ref:E1].']) {
  const requests: WriteRequest[] = []
  const services: Services = {
    embeddings: {
      name: 'fake', dimensions: DIMENSIONS,
      embed: async (t) => embed(t),
      embedBatch: async (t) => t.map(embed),
    },
    reranker: { rerank: async (_question, candidates, n) => candidates.slice(0, n) },
    writer: {
      name: 'fake-llm',
      write(request) {
        requests.push(request)
        return {
          text: (async function* () { yield* respond(request) })(),
          usage: async () => ({ tokensIn: 10, tokensOut: 5 }),
        }
      },
    },
  }
  return { services, requests }
}
