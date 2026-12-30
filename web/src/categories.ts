/** Catégorie d'un document que personne n'a classé ; elle existe toujours. */
export const DEFAULT_CATEGORY = 'general'

/** Comme sur le serveur, « java » et « Java » désignent la même catégorie. */
export const sameCategory = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
