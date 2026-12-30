import type { Pool } from 'pg'
import type { Queryable } from '../db/transaction.ts'
import { verifyPassword } from './passwords.ts'
import { createToken, hashToken } from './tokens.ts'

export type Role = 'contributor' | 'admin'
export interface User { id: string; email: string; name: string; role: Role }
/** `autoApprove` : ses propres dépôts sans alerte sont publiés dès qu'il les soumet. */
export interface SessionUser extends User { autoApprove: boolean }
export type LinkPurpose = 'invitation' | 'reset'

const MAX_FAILURES = 10
const LOCK_MINUTES = 15
export const SESSION_HOURS = 12
const LINK_HOURS: Record<LinkPurpose, number> = { invitation: 72, reset: 1 }

export const normalizeEmail = (email: string) => email.trim().toLowerCase()

/**
 * Vérifie e-mail et mot de passe. Un seul résultat en cas d'échec : compte inconnu, désactivé,
 * bloqué ou mauvais mot de passe ne se distinguent pas.
 */
export async function checkCredentials(db: Pool, email: string, password: string): Promise<SessionUser | null> {
  // L'essai est compté AVANT la vérification : des essais simultanés ne contournent pas la limite
  const { rows: [row] } = await db.query(
    `UPDATE users SET
       failed_logins = CASE WHEN locked_until <= now() THEN 1 ELSE failed_logins + 1 END,
       locked_until = CASE WHEN locked_until <= now() THEN NULL
                           WHEN failed_logins + 1 >= $2 THEN now() + make_interval(mins => $3) END
     WHERE email = $1 AND NOT disabled AND (locked_until IS NULL OR locked_until <= now())
     RETURNING id, email, name, role, auto_approve, password_hash`,
    [normalizeEmail(email), MAX_FAILURES, LOCK_MINUTES])
  if (!await verifyPassword(row?.password_hash ?? null, password)) return null
  await db.query('UPDATE users SET failed_logins = 0, locked_until = NULL WHERE id = $1', [row.id])
  return { id: row.id, email: row.email, name: row.name, role: row.role, autoApprove: row.auto_approve }
}

export async function setAutoApprove(db: Queryable, userId: string, enabled: boolean): Promise<void> {
  await db.query('UPDATE users SET auto_approve = $2 WHERE id = $1', [userId, enabled])
}

export async function createSession(db: Queryable, userId: string): Promise<string> {
  const token = createToken()
  await db.query('DELETE FROM sessions WHERE expires_at < now()')
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))',
    [hashToken(token), userId, SESSION_HOURS])
  await db.query('UPDATE users SET last_login_at = now() WHERE id = $1', [userId])
  return token
}

/** Relu à chaque requête : un compte désactivé ou dont le rôle change l'est aussitôt. */
export async function findSessionUser(db: Queryable, token: string): Promise<SessionUser | null> {
  const { rows } = await db.query(
    `SELECT u.id, u.email, u.name, u.role, u.auto_approve AS "autoApprove" FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND NOT u.disabled`, [hashToken(token)])
  return rows[0] ?? null
}

export async function deleteSession(db: Queryable, token: string): Promise<void> {
  await db.query('DELETE FROM sessions WHERE token_hash = $1', [hashToken(token)])
}

/** Crée un lien à usage unique ; les précédents du même compte cessent de fonctionner. */
export async function createAccountLink(db: Queryable, userId: string, purpose: LinkPurpose): Promise<string> {
  const token = createToken()
  await db.query('DELETE FROM account_links WHERE user_id = $1 OR expires_at < now()', [userId])
  await db.query('INSERT INTO account_links (token_hash, user_id, purpose, expires_at) VALUES ($1, $2, $3, now() + make_interval(hours => $4))',
    [hashToken(token), userId, purpose, LINK_HOURS[purpose]])
  return token
}

export async function findAccountLink(db: Queryable, tokenHash: string): Promise<{ user: User; purpose: LinkPurpose } | null> {
  const { rows: [r] } = await db.query(
    `SELECT u.id, u.email, u.name, u.role, l.purpose FROM account_links l JOIN users u ON u.id = l.user_id
     WHERE l.token_hash = $1 AND l.expires_at > now() AND NOT u.disabled`, [tokenHash])
  return r ? { user: { id: r.id, email: r.email, name: r.name, role: r.role }, purpose: r.purpose } : null
}

/** Consomme le lien ; faux s'il a déjà servi. */
export async function consumeAccountLink(db: Queryable, tokenHash: string): Promise<boolean> {
  const { rows } = await db.query('DELETE FROM account_links WHERE token_hash = $1 AND expires_at > now() RETURNING user_id', [tokenHash])
  return rows.length > 0
}

/** Change le mot de passe et ferme toutes les sessions ouvertes du compte. */
export async function setPassword(db: Queryable, userId: string, passwordHash: string): Promise<void> {
  await db.query('UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE id = $1', [userId, passwordHash])
  await db.query('DELETE FROM sessions WHERE user_id = $1', [userId])
  await db.query('DELETE FROM account_links WHERE user_id = $1', [userId])
}
