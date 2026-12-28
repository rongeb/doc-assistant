import en from '../locales/en.json'

/** Chaque code a son texte, dans chaque langue, sous « errors ». */
export type ErrorCode = keyof typeof en.errors

export class ApiError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode) {
    super(code)
    this.code = code
  }
}

/** Une panne réseau lève une erreur de fetch, sans code. */
export const toErrorCode = (error: unknown): ErrorCode => (error instanceof ApiError ? error.code : 'NETWORK')

export const isErrorCode = (code: unknown): code is ErrorCode => typeof code === 'string' && Object.hasOwn(en.errors, code)

let onSessionLost = () => {}
/** Appelé quand le serveur ne reconnaît plus la session : expirée, fermée ailleurs ou compte désactivé. */
export function setSessionLostHandler(handler: () => void) { onSessionLost = handler }

export async function call(url: string, options?: RequestInit): Promise<Response> {
  const res = await fetch(url, options)
  if (res.ok) return res
  if (res.status === 429) throw new ApiError('TOO_MANY_REQUESTS')
  if (res.status === 413) throw new ApiError('FILE_TOO_LARGE')
  const body = await res.json().catch(() => null) as { error?: unknown } | null
  if (body?.error === 'UNAUTHENTICATED') onSessionLost()
  if (isErrorCode(body?.error)) throw new ApiError(body.error)
  throw new ApiError(res.status >= 500 ? 'UNAVAILABLE' : 'INVALID_REQUEST')
}

export const json = (body: unknown, method = 'POST'): RequestInit =>
  ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
