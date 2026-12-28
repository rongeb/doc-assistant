import { readonly, shallowRef } from 'vue'
import { toErrorCode, type ErrorCode } from '../services/http.ts'

/** Lance une action à la fois, en suivant son avancement et son erreur éventuelle. */
export function useAction() {
  const pending = shallowRef(false)
  const errorCode = shallowRef<ErrorCode | null>(null)

  /** Vrai si l'action a réussi. */
  async function run(action: () => Promise<void>): Promise<boolean> {
    if (pending.value) return false
    pending.value = true
    errorCode.value = null
    try {
      await action()
      return true
    } catch (error) {
      errorCode.value = toErrorCode(error)
      return false
    } finally {
      pending.value = false
    }
  }
  return { pending: readonly(pending), errorCode: readonly(errorCode), run }
}
