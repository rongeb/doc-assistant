import { onMounted, readonly, shallowRef } from 'vue'
import { fetchCollections } from '../services/api.ts'

/** Catégories des documents en service. */
export function useVisitorCategories() {
  const categories = shallowRef<readonly string[]>([])
  onMounted(async () => {
    try {
      categories.value = await fetchCollections()
    } catch (error) {
      // Pas d'alerte à l'écran : on peut travailler sans choisir de catégorie
      console.warn('Categories not loaded', error)
    }
  })
  return readonly(categories) as Readonly<typeof categories>
}
