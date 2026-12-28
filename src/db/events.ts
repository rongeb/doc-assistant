import type { Queryable } from './transaction.ts'

/** `userId` nul : connexion refusée, ou commande lancée sur le serveur. */
export async function recordEvent(
  db: Queryable, userId: string | null, action: string, target: string | null = null, detail: object = {},
): Promise<void> {
  await db.query('INSERT INTO events (user_id, action, target, detail) VALUES ($1, $2, $3, $4::jsonb)',
    [userId, action, target, JSON.stringify(detail)])
}
