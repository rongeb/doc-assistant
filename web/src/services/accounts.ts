import type { Locale } from '../i18n.ts'
import { call, json } from './http.ts'

export type Role = 'contributor' | 'admin'
export type Provider = 'google' | 'microsoft'
export interface User { id: string; email: string; name: string; role: Role }
/** `autoApprove` : ses propres dépôts sans anomalie sont publiés dès qu'il les soumet. */
export interface SessionUser extends User { autoApprove: boolean }
export interface Session { user: SessionUser | null; providers: Provider[]; passwordReset: boolean }
export interface Account extends User { disabled: boolean; hasPassword: boolean; providers: Provider[]; lastLoginAt: string | null }

export const PROVIDER_NAMES: Record<Provider, string> = { google: 'Google', microsoft: 'Microsoft' }
/** Même longueur que sur le serveur, qui reste seul juge. */
export const PASSWORD_MIN = 15

export const fetchSession = async (): Promise<Session> => (await call('/api/auth/session')).json()
export const login = async (email: string, password: string): Promise<SessionUser> =>
  (await call('/api/auth/login', json({ email, password }))).json()
export const logout = async () => { await call('/api/auth/logout', { method: 'POST' }) }
export const requestReset = async (email: string, locale: Locale) => { await call('/api/auth/forgot', json({ email, locale })) }
export const readLink = async (token: string): Promise<{ email: string; purpose: 'invitation' | 'reset' }> =>
  (await call('/api/auth/link', json({ token }))).json()
export const setPassword = async (token: string, password: string) => { await call('/api/auth/password', json({ token, password })) }
export const changePassword = async (currentPassword: string, newPassword: string) => {
  await call('/api/auth/change-password', json({ currentPassword, newPassword }))
}
export const saveAutoApprove = async (enabled: boolean) => { await call('/api/auth/auto-approve', json({ enabled }, 'PUT')) }

/** Quitte la page pour celle du fournisseur ; avec `token`, relie ce compte externe au compte invité. */
export async function goToProvider(provider: Provider, token?: string) {
  const { url } = await (await call(`/api/auth/oidc/${provider}`, json({ token }))).json() as { url: string }
  location.assign(url)
}

/** Lien à transmettre soi-même, ou null s'il est parti par e-mail. */
type Link = Promise<string | null>
export const fetchAccounts = async (): Promise<Account[]> => (await call('/api/users')).json()
export const createAccount = async (account: { email: string; name: string; role: Role; locale: Locale }): Link =>
  (await (await call('/api/users', json(account))).json()).link
export const createLink = async (id: string, locale: Locale): Link =>
  (await (await call(`/api/users/${id}/link`, json({ locale }))).json()).link
export const updateAccount = async (id: string, change: { role?: Role; disabled?: boolean }) => {
  await call(`/api/users/${id}`, json(change, 'PATCH'))
}
