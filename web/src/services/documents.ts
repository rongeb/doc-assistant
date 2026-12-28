import en from '../locales/en.json'
import { call, json } from './http.ts'

export type RevisionStatus = keyof typeof en.status
export interface Alert { code: keyof typeof en.alerts; params: Record<string, string | number> }
export interface RevisionEvent { at: string; action: keyof typeof en.events; userName: string | null; own: boolean }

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
export interface PublishedDocument { id: string; title: string; collection: string; status: 'approved' | 'archived'; updatedAt: string }

export const fetchRevisions = async (): Promise<RevisionSummary[]> => (await call('/api/revisions')).json()
export const fetchRevision = async (id: string): Promise<Revision> => (await call(`/api/revisions/${id}`)).json()
export const fetchDocuments = async (): Promise<PublishedDocument[]> => (await call('/api/documents')).json()

/** Avec `documentId`, le fichier devient une nouvelle version de ce document. */
export async function uploadFile(file: File, documentId?: string): Promise<string> {
  const body = new FormData()
  body.append('file', file)
  const query = documentId ? `?${new URLSearchParams({ documentId })}` : ''
  return (await (await call(`/api/revisions${query}`, { method: 'POST', body })).json()).id
}
/** Le serveur télécharge la page ; `documentId` a le même effet que pour un fichier. */
export const importPage = async (url: string, documentId?: string): Promise<string> =>
  (await (await call('/api/revisions/from-url', json({ url, documentId }))).json()).id
export const copyDocument = async (documentId: string): Promise<string> =>
  (await (await call('/api/revisions/from-document', json({ documentId }))).json()).id
export const archiveDocument = async (documentId: string, archived: boolean) => {
  await call('/api/documents/archive', json({ documentId, archived }))
}

const action = (name: string) => async (id: string, body: object) => { await call(`/api/revisions/${id}/${name}`, json(body)) }
export const submitRevision = action('submit')
export const approveRevision = action('approve')
export const rejectRevision = action('reject')
export const saveRevision = async (id: string, body: { lockVersion: number; meta: Meta; markdown: string }) => {
  await call(`/api/revisions/${id}`, json(body, 'PUT'))
}
export const deleteRevision = async (id: string) => { await call(`/api/revisions/${id}`, { method: 'DELETE' }) }
