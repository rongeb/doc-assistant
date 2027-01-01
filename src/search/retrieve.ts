import type { Pool } from 'pg'
import type { Assistant } from '../assistant.ts'
import type { Services } from '../services/index.ts'
import { addRelatedReferences, hybridSearch, type Candidate, type Filters } from './hybrid.ts'

export interface Retrieval {
  /** Tout ce que la recherche a trouvé, du plus proche au moins proche. */
  found: Candidate[]
  /** Extraits à fournir au modèle ; vide si rien n'est assez pertinent. */
  candidates: Candidate[]
  isRelevant: boolean
}

/** De la question aux extraits fournis au modèle : même chemin pour les visiteurs et pour le contrôle qualité. */
export async function retrieve(
  db: Pool, { embeddings, reranker }: Pick<Services, 'embeddings' | 'reranker'>, settings: Assistant['search'],
  question: string, filters?: Filters,
): Promise<Retrieval> {
  const found = await hybridSearch(db, embeddings, question, filters, settings.candidates)
  const retained = await reranker.rerank(question, found, settings.retained)
  // Le seuil ne vaut que pour une note de reranker : un score RRF ne mesure pas la pertinence
  const isRelevant = retained.length > 0 && (retained[0]!.scoreRerank ?? 1) >= settings.relevanceThreshold
  return { found, isRelevant, candidates: isRelevant ? await addRelatedReferences(db, retained, filters) : [] }
}
