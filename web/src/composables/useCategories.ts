import { computed, onMounted, readonly, shallowRef } from 'vue'
import * as api from '../services/categories.ts'
import { useAction } from './useAction.ts'

/** Toutes les catégories, y compris celles sans document : pour classer et pour gérer. */
export function useCategories() {
  const categories = shallowRef<api.Category[]>([])
  const { pending, errorCode, run } = useAction()

  const reload = async () => { categories.value = await api.fetchCategories() }
  const act = (action: () => Promise<void>) => run(async () => {
    await action()
    await reload()
  })
  onMounted(() => run(reload))

  return {
    categories: readonly(categories) as Readonly<typeof categories>,
    names: computed(() => categories.value.map((c) => c.name)),
    pending, errorCode,
    create: (name: string) => act(() => api.createCategory(name)),
    rename: (id: string, name: string) => act(() => api.renameCategory(id, name)),
    remove: (id: string, moveTo: string) => act(() => api.deleteCategory(id, moveTo)),
  }
}
