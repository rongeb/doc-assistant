import { readonly, shallowRef, watch, type Ref } from 'vue'
import { toErrorCode, type ErrorCode } from '../services/http.ts'
import { fetchVisitorQuestions, type VisitorQuestion, type VisitorQuestionFilters } from '../services/quality.ts'

const PAGE = 50

/** Relit la liste à chaque changement de filtre ; seule la dernière demandée s'affiche. */
export function useVisitorQuestions(filters: Readonly<Ref<VisitorQuestionFilters>>) {
  /** Null avant la première réponse. */
  const questions = shallowRef<VisitorQuestion[] | null>(null)
  const hasMore = shallowRef(false)
  const loading = shallowRef(false)
  const errorCode = shallowRef<ErrorCode | null>(null)
  // On relit toute la liste, en plus long : une question posée entre-temps ne crée ni doublon ni trou
  const limit = shallowRef(PAGE)
  const version = shallowRef(0)
  watch(filters, () => { limit.value = PAGE }, { flush: 'sync' })

  watch([filters, limit, version], async ([wanted, size], _previous, onCleanup) => {
    const controller = new AbortController()
    onCleanup(() => controller.abort())
    loading.value = true
    try {
      const found = await fetchVisitorQuestions(wanted, size, controller.signal)
      if (controller.signal.aborted) return
      questions.value = found.items
      hasMore.value = found.hasMore
      errorCode.value = null
    } catch (error) {
      if (!controller.signal.aborted) errorCode.value = toErrorCode(error)
    } finally {
      if (!controller.signal.aborted) loading.value = false
    }
  }, { immediate: true })

  function refresh() { version.value++ }
  /** Après une panne, la taille voulue est déjà la bonne : on redemande la même. */
  function showMore() {
    if (errorCode.value && limit.value > (questions.value?.length ?? 0)) refresh()
    else limit.value += PAGE
  }
  return {
    questions: readonly(questions) as Readonly<typeof questions>, hasMore: readonly(hasMore), loading: readonly(loading), errorCode: readonly(errorCode),
    refresh, showMore,
  }
}
