import type { Meta } from './services/documents.ts'

/** Valeur du serveur quand le type n'est pas renseigné. */
const NO_TYPE = 'uncategorized'
const LISTS = ['tags', 'synonyms', 'related_references'] as const
const OPTIONAL = ['doc_version', 'effective_date', 'expiry_date', 'public_url'] as const

/** Ce que l'on saisit : du texte partout, les listes séparées par des virgules. */
export type RevisionForm = Record<'title' | 'collection' | 'document_type' | typeof LISTS[number] | typeof OPTIONAL[number], string>

const toList = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)
const each = <K extends string, V>(names: readonly K[], value: (name: K) => V) => Object.fromEntries(names.map((name) => [name, value(name)])) as Record<K, V>

export const toForm = (meta: Meta): RevisionForm => ({
  title: meta.title, collection: meta.collection, document_type: meta.document_type === NO_TYPE ? '' : meta.document_type,
  ...each(LISTS, (name) => meta[name].join(', ')), ...each(OPTIONAL, (name) => meta[name] ?? ''),
})
export const toMeta = (form: RevisionForm): Meta => ({
  title: form.title.trim(), collection: form.collection, document_type: form.document_type.trim() || NO_TYPE,
  ...each(LISTS, (name) => toList(form[name])), ...each(OPTIONAL, (name) => form[name].trim() || undefined),
})
