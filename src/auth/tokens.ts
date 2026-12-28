import { createHash, randomBytes } from 'node:crypto'

/** 256 bits d'aléa : impossible à deviner. */
export const createToken = () => randomBytes(32).toString('base64url')

/** Seule cette empreinte va en base. SHA-256 suffit ici : contrairement à un mot de passe, le jeton est aléatoire. */
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')
