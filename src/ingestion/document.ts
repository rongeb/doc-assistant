import { Type, type Static } from 'typebox'
import { parse, stringify } from 'yaml'
import { validate } from '../validation.ts'

const Text = Type.String({ minLength: 1 })
const IsoDate = Type.String({ format: 'date' })
const Nullable = <T extends Parameters<typeof Type.Union>[0][number]>(schema: T) =>
  Type.Optional(Type.Union([schema, Type.Null()]))

/** Catégorie d'un document que personne n'a encore classé. */
export const DEFAULT_COLLECTION = 'general'

/** En-tête YAML de chaque fichier Markdown du corpus. */
export const MetadataSchema = Type.Object({
  id: Type.String({ pattern: '^[a-z0-9_/-]+$' }),
  title: Text,
  collection: Text,
  document_type: Text,
  source_type: Text,
  source_ref: Text,
  status: Type.String({ enum: ['draft', 'approved', 'archived'] }),
  tags: Type.Array(Text, { default: [] }),
  synonyms: Type.Array(Text, { default: [] }),
  related_references: Type.Array(Text, { default: [] }),
  accepted_alerts: Type.Array(Text, { default: [] }),
  doc_version: Nullable(Text),
  effective_date: Nullable(IsoDate),
  expiry_date: Nullable(IsoDate),
  approved_by: Nullable(Text),
  approval_date: Nullable(IsoDate),
  public_url: Nullable(Type.String({ pattern: '^https?://' })),
}, { additionalProperties: false })
export type Metadata = Static<typeof MetadataSchema>

export interface CorpusDocument { meta: Metadata; markdown: string }

export function readDocument(text: string): CorpusDocument {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text)
  if (!m) throw new Error('Missing YAML header')
  return {
    meta: validate(MetadataSchema, parse(m[1]!), 'Invalid header'),
    markdown: m[2]!.replaceAll('\r\n', '\n').trim(),
  }
}

export function writeDocument({ meta, markdown }: CorpusDocument): string {
  return `---\n${stringify(meta)}---\n\n${markdown.trim()}\n`
}

const slugify = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'document'

/** En-tête de départ d'un document converti : toujours en brouillon, à compléter par la personne qui relit. */
export function draftMetadata(source: { name: string; type: string; title?: string; url?: string }): Metadata {
  const base = source.name.replace(/\.[^.]+$/, '')
  return {
    id: slugify(base),
    title: source.title || base,
    collection: DEFAULT_COLLECTION,
    document_type: 'uncategorized',
    source_type: source.type,
    source_ref: source.url ?? source.name,
    status: 'draft',
    tags: [],
    synonyms: [],
    related_references: [],
    accepted_alerts: [],
    ...(source.url && { public_url: source.url }),
  }
}
