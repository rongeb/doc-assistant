import { onMounted, readonly, shallowRef } from 'vue'
import * as api from '../services/documents.ts'
import { useAction } from './useAction.ts'

/** Charge une version et la fait avancer, du brouillon à la validation. */
export function useRevision(id: string) {
  const revision = shallowRef<api.Revision | null>(null)
  const { pending, errorCode, run } = useAction()

  const reload = async () => { revision.value = await api.fetchRevision(id) }
  const lock = () => ({ lockVersion: revision.value!.lockVersion })
  const act = (action: () => Promise<void>) => run(async () => {
    await action()
    await reload()
  })
  onMounted(() => run(reload))

  const store = (meta: api.Meta, markdown: string) => api.saveRevision(id, { ...lock(), meta, markdown })
  return {
    revision: readonly(revision) as Readonly<typeof revision>, pending, errorCode,
    save: (meta: api.Meta, markdown: string) => act(() => store(meta, markdown)),
    /** Enregistre d'abord : on soumet toujours ce qui est à l'écran. */
    submit: (meta: api.Meta, markdown: string) => run(async () => {
      await store(meta, markdown)
      await reload()
      // Relu même après un échec : le document peut être soumis sans avoir pu être publié
      try { await api.submitRevision(id, lock()) } finally { await reload() }
    }),
    approve: () => act(() => api.approveRevision(id, { ...lock(), acceptAlerts: revision.value!.alerts.length > 0 })),
    reject: (reason: string) => act(() => api.rejectRevision(id, { ...lock(), reason })),
    remove: () => run(() => api.deleteRevision(id)),
  }
}
