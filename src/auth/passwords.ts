import { createHash } from 'node:crypto'
import { hash, verify, type Options } from '@node-rs/argon2'

// Argon2id : au-dessus du minimum recommandé par l'OWASP (19 Mio, 2 passes). Le sel est aléatoire et propre à chaque hachage.
const ARGON2: Options = { algorithm: 2, memoryCost: 64 * 1024, timeCost: 3, parallelism: 1 }

// NIST SP 800-63B : la longueur protège, pas les règles de composition
export const PASSWORD_MIN = 15
export const PASSWORD_MAX = 128

const normalize = (password: string) => password.normalize('NFKC')

export const hashPassword = (password: string) => hash(normalize(password), ARGON2)

let decoy: Promise<string> | undefined

/** Sans compte ou sans mot de passe, on vérifie quand même un leurre : la durée ne révèle pas si le compte existe. */
export async function verifyPassword(storedHash: string | null, password: string): Promise<boolean> {
  decoy ??= hashPassword('decoy')
  const matches = await verify(storedHash ?? await decoy, normalize(password))
  return storedHash !== null && matches
}

export type PasswordProblem = 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_SIMPLE' | 'PASSWORD_LEAKED'

/** Renvoie ce qui empêche d'accepter un nouveau mot de passe, ou null. */
export async function checkNewPassword(password: string, email: string, pwnedCheck: boolean): Promise<PasswordProblem | null> {
  const value = normalize(password)
  if ([...value].length < PASSWORD_MIN) return 'PASSWORD_TOO_SHORT'
  const lower = value.toLowerCase()
  const login = email.split('@')[0]!
  if (new Set(lower).size < 6 || (login.length > 3 && lower.includes(login))) return 'PASSWORD_TOO_SIMPLE'
  if (pwnedCheck && await isPwned(value)) return 'PASSWORD_LEAKED'
  return null
}

/** Mot de passe présent dans une fuite connue ? Seuls 5 caractères de son empreinte sortent d'ici. */
async function isPwned(password: string): Promise<boolean> {
  const sha1 = createHash('sha1').update(password).digest('hex').toUpperCase()
  try {
    const res = await fetch(`https://api.pwnedpasswords.com/range/${sha1.slice(0, 5)}`, {
      headers: { 'add-padding': 'true' }, signal: AbortSignal.timeout(3000),
    })
    if (!res.ok) return false
    return (await res.text()).split('\n').some((line) => {
      const [suffix, count] = line.trim().split(':')
      return suffix === sha1.slice(5) && count !== '0'
    })
  } catch {
    return false            // service injoignable : on ne bloque pas les comptes pour autant
  }
}
