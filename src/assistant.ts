import { readFile } from 'node:fs/promises'
import { Type, type Static } from 'typebox'
import { validate } from './validation.ts'

const Text = Type.String({ minLength: 1 })

/** Textes de l'assistant dans une langue. */
const LocaleTexts = Type.Object({
  name: Text,
  description: Type.String({ default: '' }),
  scope: Text,
  suggestions: Type.Array(Text, { default: [] }),
  contact: Type.Optional(Type.Object({ label: Text, url: Text })),
  disclaimer: Type.String({ default: '' }),
  forbiddenPatterns: Type.Array(Text, { default: [] }),
  messages: Type.Object({ outOfScope: Text, cautious: Text }),
}, { additionalProperties: false })
export type LocaleTexts = Static<typeof LocaleTexts>

/** Tout ce qui dépend du domaine traité vit dans ce fichier de configuration, pas dans le code. */
const AssistantSchema = Type.Object({
  instructions: Type.Array(Text, { default: [] }),
  search: Type.Object({
    candidates: Type.Integer({ minimum: 1, maximum: 100, default: 20 }),
    retained: Type.Integer({ minimum: 1, maximum: 20, default: 5 }),
    relevanceThreshold: Type.Number({ minimum: 0, maximum: 1, default: 0.35 }),
  }, { default: {} }),
  locales: Type.Object({ en: LocaleTexts, fr: LocaleTexts }, { additionalProperties: false }),
}, { additionalProperties: false })
export type Assistant = Static<typeof AssistantSchema>

export async function loadAssistant(path: string): Promise<Assistant> {
  const assistant = validate(AssistantSchema, JSON.parse(await readFile(path, 'utf8')), path)
  for (const { forbiddenPatterns } of Object.values(assistant.locales)) {
    for (const pattern of forbiddenPatterns) new RegExp(pattern, 'i')   // échoue au démarrage, pas en pleine réponse
  }
  return assistant
}
