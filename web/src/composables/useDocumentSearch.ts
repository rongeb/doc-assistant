import { readonly, shallowRef, watch, type Ref } from 'vue'
import { searchDocuments, type SearchFilters, type SearchPage } from '../services/documents.ts'
import { toErrorCode, type ErrorCode } from '../services/http.ts'

const TYPING_MS = 250

/** Relance la recherche à chaque changement ; seule la dernière demandée s'affiche. */
export function useDocumentSearch(filters: Readonly<Ref<SearchFilters>>) {
  const results = shallowRef<SearchPage | null>(null)
  const errorCode = shallowRef<ErrorCode | null>(null)
  const version = shallowRef(0)

  watch([filters, version], async ([wanted], [previous], onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    // En cours de frappe, on attend une pause ; un filtre choisi agit tout de suite
    if (previous && previous.q !== wanted.q) await new Promise((resolve) => { setTimeout(resolve, TYPING_MS) })
    if (controller.signal.aborted) return
    try {
      const found = await searchDocuments(wanted, controller.signal)
      if (controller.signal.aborted) return
      results.value = found
      errorCode.value = null
    } catch (error) {
      if (!controller.signal.aborted) errorCode.value = toErrorCode(error)
    }
  }, { immediate: true })

  return { results: readonly(results) as Readonly<typeof results>, errorCode: readonly(errorCode), refresh: () => { version.value++ } }
}
