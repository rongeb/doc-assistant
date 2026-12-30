import en from '../locales/en.json'
import { call, json } from './http.ts'

export const REVISION_STATUSES = ['draft', 'submitted', 'rejected', 'approved', 'superseded', 'archived'] as const
export type RevisionStatus = typeof REVISION_STATUSES[number]
export interface Alert { code: keyof typeof en.alerts; params: Record<string, string | number> }
export interface RevisionEvent { at: string; action: keyof typeof en.events; userName: string | null; own: boolean; automatic: boolean }

/** Champs de l'en-tête que l'on peut modifier. */
export interface Meta {
  title: string
  collection: string
  document_type: string
  tags: string[]
  synonyms: string[]
  related_references: string[]
  doc_version?: string | null
  effective_date?: string | null
  expiry_date?: string | null
  public_url?: string | null
}
export interface RevisionSummary {
  id: string
  documentId: string
  title: string
  status: RevisionStatus
  alertCount: number
  authorId: string
  authorName: string
  updatedAt: string
}
export interface Revision extends RevisionSummary {
  lockVersion: number
  meta: Meta
  markdown: string
  alerts: Alert[]
  sourceName: string | null
  sourceText: string | null
  reviewerName: string | null
  rejectionReason: string | null
  events: RevisionEvent[]
}
export interface PublishedDocument {
  id: string
  title: string
  collection: string
  status: 'approved' | 'archived'
  /** Versions déposées ici, brouillons compris. */
  versionCount: number
  updatedAt: string
}

export interface SearchFilters { q: string; status: RevisionStatus | null; category: string | null; page: number }
/** Un document publié ou archivé, ou une version qui n'est pas celle publiée. */
export interface SearchResult {
  documentId: string
  /** Version à ouvrir ; null si elle n'est pas accessible à cette personne. */
  revisionId: string | null
  title: string
  source: string
  collection: string
  status: RevisionStatus
  authorName: string | null
  versionCount: number
  updatedAt: string
}
export interface SearchPage { total: number; pageSize: number; items: SearchResult[] }

export const fetchRevisions = async (): Promise<RevisionSummary[]> => (await call('/api/revisions')).json()
export const fetchRevision = async (id: string): Promise<Revision> => (await call(`/api/revisions/${id}`)).json()
export const fetchDocuments = async (): Promise<PublishedDocument[]> => (await call('/api/documents')).json()

export async function searchDocuments({ q, status, category, page }: SearchFilters, signal: AbortSignal): Promise<SearchPage> {
  const query = new URLSearchParams({ q, page: String(page), ...(status && { status }), ...(category && { collection: category }) })
  return (await call(`/api/documents/search?${query}`, { signal })).json()
}

/** Nouvelle version d'un document, dont elle garde la catégorie, ou nouveau document. */
export type Destination = { documentId: string } | { collection: string }
export async function uploadFile(file: File, destination: Destination): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  return (await (await call(`/api/revisions?${new URLSearchParams(destination)}`, { method: 'POST', body })).json()).id
}
/** Le serveur télécharge la page. */
export const importPage = async (url: string, destination: Destination): Promise<string> =>
  (await (await call('/api/revisions/from-url', json({ url, ...destination }))).json()).id
export const copyDocument = async (documentId: string): Promise<string> =>
  (await (await call('/api/revisions/from-document', json({ documentId }))).json()).id
export const archiveDocument = async (documentId: string, archived: boolean) => {
  await call('/api/documents/archive', json({ documentId, archived }))
}
/** Définitif : document, versions et fichiers d'origine. */
export const deleteDocument = async (documentId: string) => { await call('/api/documents/delete', json({ documentId })) }

const action = (name: string) => async (id: string, body: object) => { await call(`/api/revisions/${id}/${name}`, json(body)) }
export const submitRevision = action('submit')
export const approveRevision = action('approve')
export const rejectRevision = action('reject')
export const saveRevision = async (id: string, body: { lockVersion: number; meta: Meta; markdown: string }) => {
  await call(`/api/revisions/${id}`, json(body, 'PUT'))
}
export const deleteRevision = async (id: string) => { await call(`/api/revisions/${id}`, { method: 'DELETE' }) }
