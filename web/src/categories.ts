/** Catégorie d'un document que personne n'a classé ; elle existe toujours. */
export const DEFAULT_CATEGORY = 'general'

/** Comme sur le serveur, « java » et « Java » désignent la même catégorie. */
export const sameCategory = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

/** Catégorie à laquelle limiter une question ; null : tous les documents, ce que fait aussi « Général ». */
export const searchScope = (category: string | null) => (category === null || sameCategory(category, DEFAULT_CATEGORY) ? null : category)
