import { Type, type Static } from 'typebox'

// Ajouter une langue : la déclarer ici, dans config/assistant.json et dans web/src/i18n
export const LOCALES = ['en', 'fr'] as const
export type Locale = typeof LOCALES[number]
export const DEFAULT_LOCALE: Locale = 'en'

export const LocaleSchema = Type.Union([Type.Literal('en'), Type.Literal('fr')], { default: DEFAULT_LOCALE })

/** Langue de réponse demandée au modèle. */
export const ANSWER_LANGUAGE: Record<Static<typeof LocaleSchema>, string> = {
  en: 'English',
  fr: 'French, addressing the user as "vous"',
}
