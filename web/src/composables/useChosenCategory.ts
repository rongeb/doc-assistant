import { computed, shallowRef, type Ref } from 'vue'
import { sameCategory, searchScope } from '../categories.ts'

const STORAGE_KEY = 'category'

/** Catégorie choisie, retenue d'une visite à l'autre. Null : toutes, y compris quand il n'y a pas de choix à proposer. */
export function useChosenCategory(categories: Readonly<Ref<readonly string[]>>) {
  const saved = shallowRef(read())
  return computed({
    get: () => {
      const wanted = searchScope(saved.value)
      if (wanted === null || categories.value.length < 2) return null
      return categories.value.find((name) => sameCategory(name, wanted)) ?? null
    },
    set: (category) => {
      saved.value = category
      store(category)
    },
  })
}

function read(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null            // stockage bloqué par le navigateur
  }
}
function store(category: string | null) {
  try {
    if (category === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, category)
  } catch {
    // le choix vaut alors pour cette visite seulement
  }
}
