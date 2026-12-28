import { createI18n } from 'vue-i18n'
import en from './locales/en.json'
import fr from './locales/fr.json'

// Le nom de chaque langue s'écrit dans cette langue : il ne se traduit pas
export const LOCALES = { en: 'English', fr: 'Français' } as const
export type Locale = keyof typeof LOCALES
type Messages = typeof en

const STORAGE_KEY = 'locale'

/** Langue choisie lors d'une visite précédente, sinon l'anglais, quelle que soit la langue du navigateur. */
function savedLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return saved !== null && Object.hasOwn(LOCALES, saved) ? saved as Locale : 'en'
  } catch {
    return 'en'            // stockage bloqué par le navigateur
  }
}

export const i18n = createI18n<[Messages], Locale, false>({
  legacy: false,
  locale: savedLocale(),
  fallbackLocale: 'en',
  messages: { en, fr },
  // En français, zéro est au singulier
  pluralRules: { fr: (n, forms) => (forms > 1 && n >= 2 ? 1 : 0) },
})
document.documentElement.lang = i18n.global.locale.value

export function setLocale(locale: Locale) {
  i18n.global.locale.value = locale
  document.documentElement.lang = locale
  try {
    localStorage.setItem(STORAGE_KEY, locale)
  } catch {
    // le choix vaut alors pour cette visite seulement
  }
}
