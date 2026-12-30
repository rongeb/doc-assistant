import { readonly, shallowRef } from 'vue'
import { ApiError, toErrorCode, type ErrorCode, type ErrorParams } from '../services/http.ts'

/** Lance une action à la fois, en suivant son avancement et son erreur éventuelle. */
export function useAction() {
  const pending = shallowRef(false)
  const errorCode = shallowRef<ErrorCode | null>(null)
  const errorParams = shallowRef<ErrorParams>({})

  /** Vrai si l'action a réussi. */
  async function run(action: () => Promise<void>): Promise<boolean> {
    if (pending.value) return false
    pending.value = true
    errorCode.value = null
    try {
      await action()
      return true
    } catch (error) {
      errorParams.value = error instanceof ApiError ? error.params : {}
      errorCode.value = toErrorCode(error)
      return false
    } finally {
      pending.value = false
    }
  }
  return { pending: readonly(pending), errorCode: readonly(errorCode), errorParams: readonly(errorParams), run }
}
