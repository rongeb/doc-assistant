import './clean-env.ts' // en premier
import { createOpenAI } from '@ai-sdk/openai'
import type { Config } from '../config.ts'
import { createEmbeddings, type Embeddings } from './embeddings.ts'
import { createWriter, type Writer } from './writer.ts'
import { createReranker, type Reranker } from './reranker.ts'

export interface Services { embeddings: Embeddings; reranker: Reranker; writer: Writer }

/** Seul endroit qui connaît le fournisseur : pour en changer, remplacer createOpenAI ici. */
export function createServices(config: Config, onFailure?: (error: unknown) => void): Services {
  const openai = createOpenAI({ apiKey: config.OPENAI_API_KEY, baseURL: config.OPENAI_BASE_URL || undefined })
  return {
    embeddings: createEmbeddings(openai.embeddingModel(config.EMBEDDING_MODEL), config.EMBEDDING_MODEL, config.EMBEDDING_DIMS),
    reranker: createReranker({ url: config.RERANK_URL, model: config.RERANK_MODEL, key: config.RERANK_API_KEY, onFailure }),
    writer: createWriter(
      config.LLM_API === 'chat' ? openai.chat(config.LLM_MODEL) : openai(config.LLM_MODEL),
      config.LLM_MODEL,
    ),
  }
}
