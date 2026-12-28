import { computed, shallowRef, type Ref } from 'vue'
import { sameTopic } from '../topics.ts'

const STORAGE_KEY = 'topic'

/** Thème choisi, retenu d'une visite à l'autre. Null : tous, y compris quand il n'y a pas de choix à proposer. */
export function useChosenTopic(topics: Readonly<Ref<readonly string[]>>) {
  const saved = shallowRef(read())
  return computed({
    get: () => {
      const wanted = saved.value
      if (wanted === null || topics.value.length < 2) return null
      return topics.value.find((name) => sameTopic(name, wanted)) ?? null
    },
    set: (topic) => {
      saved.value = topic
      store(topic)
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
function store(topic: string | null) {
  try {
    if (topic === null) localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, topic)
  } catch {
    // le choix vaut alors pour cette visite seulement
  }
}
