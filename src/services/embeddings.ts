import { embed, embedMany, type EmbeddingModel } from 'ai'

export interface Embeddings {
  name: string
  dimensions: number
  embed(text: string): Promise<number[]>
  embedBatch(texts: string[]): Promise<number[][]>
}

const BATCH_SIZE = 96

export function createEmbeddings(model: EmbeddingModel, name: string, dimensions: number): Embeddings {
  const providerOptions = { openai: { dimensions } }

  function check(vector: number[]): number[] {
    if (vector.length === dimensions) return vector
    throw new Error(`${name} returned ${vector.length} dimensions instead of ${dimensions} (EMBEDDING_DIMS)`)
  }

  return {
    name,
    dimensions,
    async embed(text) {
      const { embedding } = await embed({ model, value: text, providerOptions })
      return check(embedding)
    },
    async embedBatch(texts) {
      const vectors: number[][] = []
      for (let i = 0; i < texts.length; i += BATCH_SIZE) {
        const { embeddings } = await embedMany({ model, values: texts.slice(i, i + BATCH_SIZE), providerOptions })
        vectors.push(...embeddings.map(check))
      }
      return vectors
    },
  }
}
