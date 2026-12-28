import { readonly, shallowRef, watch, type Ref } from 'vue'
import type { Locale } from '../i18n.ts'
import { fetchInfo, type AssistantInfo } from '../services/api.ts'

/** Présentation de l'assistant, rechargée à chaque changement de langue. */
export function useAssistantInfo(locale: Readonly<Ref<Locale>>) {
  const info = shallowRef<AssistantInfo | null>(null)

  watch(locale, async (requested) => {
    try {
      const loaded = await fetchInfo(requested)
      if (requested === locale.value) info.value = loaded      // sinon la langue a encore changé entre-temps
    } catch {
      // sans ces informations, on peut quand même poser une question
    }
  }, { immediate: true })

  return readonly(info)
}
