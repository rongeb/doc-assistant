import type { Pool } from 'pg'
import { checkStructure, compareQuantities, type Alert } from '../ingestion/checks.ts'
import type { Metadata } from '../ingestion/document.ts'
import { indexDocument } from '../ingestion/indexer.ts'
import type { DocumentProcessor } from '../ingestion/processor.ts'
import type { Embeddings } from '../services/embeddings.ts'
import { recordEvent } from './events.ts'
import { transaction, type Queryable } from './transaction.ts'

export type RevisionStatus = 'draft' | 'submitted' | 'rejected' | 'approved' | 'superseded'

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
  meta: Metadata
  markdown: string
  alerts: Alert[]
  sourceName: string | null
  sourceText: string | null
  reviewerName: string | null
  rejectionReason: string | null
}

const SUMMARY = `r.id, r.document_id, r.meta->>'title' AS title, r.status, jsonb_array_length(r.alerts) AS alert_count,
  r.created_by, a.name AS author_name, r.updated_at`

const toSummary = (r: Record<string, any>): RevisionSummary => ({
  id: r.id, documentId: r.document_id, title: r.title, status: r.status, alertCount: r.alert_count,
  authorId: r.created_by, authorName: r.author_name, updatedAt: r.updated_at.toISOString(),
})

/** `authorId` nul : les versions de tout le monde. */
export async function listRevisions(db: Queryable, authorId: string | null): Promise<RevisionSummary[]> {
  const { rows } = await db.query(
    `SELECT ${SUMMARY} FROM revisions r JOIN users a ON a.id = r.created_by
     WHERE $1::uuid IS NULL OR r.created_by = $1 ORDER BY r.updated_at DESC LIMIT 200`, [authorId])
  return rows.map(toSummary)
}

export async function findRevision(db: Queryable, id: string): Promise<Revision | null> {
  const { rows: [r] } = await db.query(
    `SELECT ${SUMMARY}, r.lock_version, r.meta, r.markdown, r.alerts, r.source_name, r.source_text, r.rejection_reason,
            v.name AS reviewer_name
     FROM revisions r JOIN users a ON a.id = r.created_by LEFT JOIN users v ON v.id = r.reviewed_by
     WHERE r.id = $1`, [id])
  return r ? {
    ...toSummary(r), lockVersion: r.lock_version, meta: r.meta, markdown: r.markdown, alerts: r.alerts,
    sourceName: r.source_name, sourceText: r.source_text, reviewerName: r.reviewer_name, rejectionReason: r.rejection_reason,
  } : null
}

const findAlerts = (markdown: string, sourceText: string | null) =>
  [...(sourceText === null ? [] : compareQuantities(sourceText, markdown)), ...checkStructure(markdown)]

export interface NewRevision {
  meta: Metadata
  markdown: string
  sourceName?: string
  sourceText?: string
  /** Déjà connues après une conversion. */
  alerts?: Alert[]
  sourceFile?: Buffer
}

export async function createRevision(db: Pool, userId: string, r: NewRevision): Promise<string> {
  return transaction(db, async (client) => {
    const { rows: [row] } = await client.query(
      `INSERT INTO revisions (document_id, meta, markdown, alerts, source_name, source_text, source_file, created_by)
       VALUES ($1, $2::jsonb, $3, $4::jsonb, $5, $6, $7, $8) RETURNING id`,
      [r.meta.id, JSON.stringify(r.meta), r.markdown, JSON.stringify(r.alerts ?? findAlerts(r.markdown, r.sourceText ?? null)),
        r.sourceName ?? null, r.sourceText ?? null, r.sourceFile ?? null, userId])
    await recordEvent(client, userId, 'revision_created', row.id, { documentId: r.meta.id })
    return row.id
  })
}

/** Premier identifiant libre : tarifs, tarifs-2, tarifs-3… */
export async function freeDocumentId(db: Queryable, wanted: string): Promise<string> {
  const { rows } = await db.query(
    `SELECT id FROM documents WHERE id = $1 OR starts_with(id, $1 || '-')
     UNION SELECT document_id FROM revisions WHERE document_id = $1 OR starts_with(document_id, $1 || '-')`, [wanted])
  const taken = new Set(rows.map((r) => r.id))
  let id = wanted
  for (let n = 2; taken.has(id); n++) id = `${wanted}-${n}`
  return id
}

/**
 * Les changements d'état ne réussissent que si la version est encore telle que la personne l'a lue
 * (`lockVersion`) ; sinon ils renvoient faux.
 */
export async function updateRevision(
  db: Pool, userId: string, revision: Revision, lockVersion: number, meta: Metadata, markdown: string,
): Promise<boolean> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      `UPDATE revisions SET meta = $3::jsonb, markdown = $4, alerts = $5::jsonb, lock_version = lock_version + 1, updated_at = now()
       WHERE id = $1 AND lock_version = $2 AND status IN ('draft', 'rejected') RETURNING id`,
      [revision.id, lockVersion, JSON.stringify(meta), markdown, JSON.stringify(findAlerts(markdown, revision.sourceText))])
    if (!rows.length) return false
    await recordEvent(client, userId, 'revision_updated', revision.id)
    return true
  })
}

export async function submitRevision(db: Pool, userId: string, id: string, lockVersion: number): Promise<boolean> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      `UPDATE revisions SET status = 'submitted', rejection_reason = NULL, submitted_at = now(), updated_at = now(), lock_version = lock_version + 1
       WHERE id = $1 AND lock_version = $2 AND status IN ('draft', 'rejected') RETURNING id`, [id, lockVersion])
    if (!rows.length) return false
    await recordEvent(client, userId, 'revision_submitted', id)
    return true
  })
}

export async function rejectRevision(db: Pool, userId: string, id: string, lockVersion: number, reason: string): Promise<boolean> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      `UPDATE revisions SET status = 'rejected', rejection_reason = $3, reviewed_by = $4, reviewed_at = now(), updated_at = now(),
              lock_version = lock_version + 1
       WHERE id = $1 AND lock_version = $2 AND status = 'submitted' RETURNING id`, [id, lockVersion, reason, userId])
    if (!rows.length) return false
    await recordEvent(client, userId, 'revision_rejected', id, { reason })
    return true
  })
}

export async function deleteRevision(db: Pool, userId: string, id: string): Promise<boolean> {
  return transaction(db, async (client) => {
    const { rows } = await client.query(
      `DELETE FROM revisions WHERE id = $1 AND status IN ('draft', 'rejected') RETURNING document_id`, [id])
    if (!rows.length) return false
    await recordEvent(client, userId, 'revision_deleted', id, { documentId: rows[0].document_id })
    return true
  })
}

/**
 * Valide et indexe d'un seul tenant : si l'indexation échoue, rien ne change et l'ancienne version reste en service.
 */
export async function approveRevision(
  db: Pool, { embeddings, chunk }: { embeddings: Embeddings; chunk: DocumentProcessor['chunk'] }, reviewer: { id: string; name: string }, revision: Revision, lockVersion: number,
): Promise<boolean> {
  const meta: Metadata = {
    ...revision.meta, status: 'approved', accepted_alerts: revision.alerts.map((a) => a.message),
    approved_by: reviewer.name, approval_date: new Date().toISOString().slice(0, 10),
  }
  const stale = new Error('stale revision')
  try {
    await indexDocument(db, embeddings, { meta, markdown: revision.markdown }, {
      force: true,
      chunk,
      async inTransaction(client) {
        const { rows } = await client.query(
          `UPDATE revisions SET status = 'approved', meta = $3::jsonb, reviewed_by = $4, reviewed_at = now(), updated_at = now(),
                  lock_version = lock_version + 1
           WHERE id = $1 AND lock_version = $2 AND status = 'submitted' RETURNING id`,
          [revision.id, lockVersion, JSON.stringify(meta), reviewer.id])
        if (!rows.length) throw stale
        await client.query(
          `UPDATE revisions SET status = 'superseded' WHERE document_id = $1 AND status = 'approved' AND id <> $2`,
          [revision.documentId, revision.id])
        await recordEvent(client, reviewer.id, 'revision_approved', revision.id,
          { documentId: revision.documentId, alerts: revision.alerts.length, own: revision.authorId === reviewer.id })
      },
    })
    return true
  } catch (e) {
    if (e === stale) return false
    throw e
  }
}
