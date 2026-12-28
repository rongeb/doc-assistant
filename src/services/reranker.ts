import type { Candidate } from '../search/hybrid.ts'

export interface Reranker {
  rerank(question: string, candidates: Candidate[], retained: number): Promise<Candidate[]>
}

interface Options { url: string; model: string; key: string; onFailure?: (error: unknown) => void }

/** API de reranking au format Cohere / Jina. En panne, on garde l'ordre de la recherche hybride. */
export function createReranker({ url, model, key, onFailure }: Options): Reranker {
  return {
    async rerank(question, candidates, retained) {
      if (!url || candidates.length === 0) return candidates.slice(0, retained)
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify({ model, query: question, documents: candidates.map((c) => c.content), top_n: retained }),
          signal: AbortSignal.timeout(5000),
        })
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const { results } = await res.json() as { results: { index: number; relevance_score: number }[] }
        return results.flatMap((r) => {
          const candidate = candidates[r.index]
          return candidate ? [{ ...candidate, scoreRerank: r.relevance_score }] : []
        })
      } catch (error) {
        onFailure?.(error)
        return candidates.slice(0, retained)
      }
    },
  }
}
