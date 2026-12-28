/** Valeur que le serveur donne aux documents que personne n'a classés. */
const UNSORTED = 'uncategorized'

/** Comme sur le serveur, « java » et « Java » désignent le même thème. */
export const sameTopic = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
export const isUnsorted = (topic: string) => sameTopic(topic, UNSORTED)
