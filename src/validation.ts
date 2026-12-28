import type { Static, TSchema } from 'typebox'
import { Value } from 'typebox/value'

/** Vérifie une valeur (valeurs par défaut comprises) et liste toutes les erreurs d'un coup. */
export function validate<S extends TSchema>(schema: S, raw: unknown, context: string): Static<S> {
  const value = Value.Default(schema, structuredClone(raw))
  if (Value.Check(schema, value)) return value as Static<S>
  const details = [...Value.Errors(schema, value)]
    .map((e) => `${e.instancePath || '(root)'} ${e.message}`)
  throw new Error(`${context}: ${details.join('; ')}`)
}
