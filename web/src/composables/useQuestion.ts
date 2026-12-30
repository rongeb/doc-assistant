import { onScopeDispose, readonly, shallowRef, type Ref } from 'vue'
import type { Locale } from '../i18n.ts'
import { sendQuestion, type Source } from '../services/api.ts'
import { ApiError, toErrorCode, type ErrorCode } from '../services/http.ts'
import { readEvents } from '../services/sse.ts'

/** Pose une question et suit la réponse au fil de son écriture, dans la langue affichée. */
export function useQuestion(locale: Readonly<Ref<Locale>>) {
  const sessionId = crypto.randomUUID()
  const answer = shallowRef('')
  /** Catégorie de la dernière question : le choix a pu changer depuis. */
  const category = shallowRef<string | null>(null)
  const sources = shallowRef<Source[]>([])
  const exchangeId = shallowRef<string | null>(null)
  const errorCode = shallowRef<ErrorCode | null>(null)
  const pending = shallowRef(false)
  let request: AbortController | undefined

  async function ask(question: string, collection: string | null = null) {
    if (pending.value) return
    pending.value = true
    answer.value = ''
    category.value = collection
    sources.value = []
    exchangeId.value = null
    errorCode.value = null
    request = new AbortController()

    try {
      let done = false
      for await (const { name, data } of readEvents(await sendQuestion({ question, collection, locale: locale.value, sessionId, signal: request.signal }))) {
        switch (name) {
          case 'sources': sources.value = data as Source[]; break
          case 'text': answer.value += data as string; break
          case 'replacement':
            answer.value = data as string
            sources.value = []
            break
          case 'done':
            exchangeId.value = (data as { exchangeId: string | null }).exchangeId
            done = true
            break
          case 'error': throw new ApiError('ANSWER_FAILED')
        }
      }
      if (!done) throw new ApiError('INTERRUPTED')
    } catch (error) {
      if (!request.signal.aborted) errorCode.value = toErrorCode(error)
    } finally {
      pending.value = false
    }
  }

  onScopeDispose(() => request?.abort())

  return {
    answer: readonly(answer), category: readonly(category), sources: readonly(sources), exchangeId: readonly(exchangeId),
    errorCode: readonly(errorCode), pending: readonly(pending), ask,
  }
}
