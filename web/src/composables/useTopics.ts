import { onMounted, readonly, shallowRef } from 'vue'
import { fetchCollections } from '../services/api.ts'

/** Thèmes des documents en service. */
export function useTopics() {
  const topics = shallowRef<readonly string[]>([])
  onMounted(async () => {
    try {
      topics.value = await fetchCollections()
    } catch (error) {
      // Pas d'alerte à l'écran : on peut travailler sans choisir de thème
      console.warn('Topics not loaded', error)
    }
  })
  return readonly(topics) as Readonly<typeof topics>
}
