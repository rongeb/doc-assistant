import { createHash } from 'node:crypto'
import type { Pool, PoolClient } from 'pg'
import pgvector from 'pgvector/pg'
import { transaction } from '../db/transaction.ts'
import type { Embeddings } from '../services/embeddings.ts'
import { chunkDocument, type Chunk } from './chunking.ts'
import type { CorpusDocument, Metadata } from './document.ts'

/** Ce qui accompagne chaque extrait jusqu'à la réponse. */
export interface ChunkMetadata {
  title: string
  doc_version: string | null
  public_url: string | null
  related_references: string[]
}

const toChunkMetadata = (meta: Metadata): ChunkMetadata => ({
  title: meta.title,
  doc_version: meta.doc_version ?? null,
  public_url: meta.public_url ?? null,
  related_references: meta.related_references,
})

interface IndexOptions {
  force?: boolean
  /** Le serveur découpe dans un worker ; les commandes, directement. */
  chunk?: (markdown: string, meta: Metadata) => Chunk[] | Promise<Chunk[]>
  /** Exécuté dans la même transaction : tout réussit, ou rien ne change. */
  inTransaction?: (client: PoolClient) => Promise<void>
}

export async function indexDocument(
  db: Pool, embeddings: Embeddings, { meta, markdown }: CorpusDocument, { force = false, chunk = chunkDocument, inTransaction }: IndexOptions = {},
): Promise<{ status: 'unchanged' | 'indexed'; chunkCount: number }> {
  // Les métadonnées et le modèle comptent : passer un document de brouillon à valide doit le mettre à jour
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([meta, markdown, embeddings.name, embeddings.dimensions])).digest('hex')
  const { rows } = await db.query('SELECT fingerprint FROM documents WHERE id = $1', [meta.id])
  if (!force && rows[0]?.fingerprint === fingerprint) return { status: 'unchanged', chunkCount: 0 }

  const chunks = await chunk(markdown, meta)
  if (chunks.length === 0) throw new Error('Empty document')
  const vectors = await embeddings.embedBatch(chunks.map((c) => c.indexedContent))   // lent : hors transaction

  await transaction(db, async (client) => {
    await inTransaction?.(client)
    await client.query(
      `INSERT INTO documents (id, title, collection, document_type, tags, source_type, source_ref, doc_version,
                              effective_date, expiry_date, status, approved_by, approval_date, content_md, fingerprint, meta)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16::jsonb)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title, collection = EXCLUDED.collection, document_type = EXCLUDED.document_type,
         tags = EXCLUDED.tags, source_type = EXCLUDED.source_type, source_ref = EXCLUDED.source_ref,
         doc_version = EXCLUDED.doc_version, effective_date = EXCLUDED.effective_date, expiry_date = EXCLUDED.expiry_date,
         status = EXCLUDED.status, approved_by = EXCLUDED.approved_by, approval_date = EXCLUDED.approval_date,
         content_md = EXCLUDED.content_md, fingerprint = EXCLUDED.fingerprint, meta = EXCLUDED.meta, updated_at = now()`,
      [meta.id, meta.title, meta.collection, meta.document_type, meta.tags, meta.source_type, meta.source_ref,
        meta.doc_version ?? null, meta.effective_date ?? null, meta.expiry_date ?? null, meta.status,
        meta.approved_by ?? null, meta.approval_date ?? null, markdown, fingerprint, JSON.stringify(meta)],
    )
    await client.query('DELETE FROM chunks WHERE document_id = $1', [meta.id])

    const metadata = JSON.stringify(toChunkMetadata(meta))
    for (const [i, c] of chunks.entries()) {
      await client.query(
        `INSERT INTO chunks (id, document_id, position, heading_path, section, content, indexed_content,
                               token_count, embedding, embedding_model, metadata)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::vector, $10, $11::jsonb)`,
        [`${meta.id}#c${String(c.position).padStart(3, '0')}`, meta.id, c.position, c.headingPath, c.section, c.content,
          c.indexedContent, c.tokenCount, pgvector.toSql(vectors[i]!), embeddings.name, metadata],
      )
    }
  })
  return { status: 'indexed', chunkCount: chunks.length }
}
