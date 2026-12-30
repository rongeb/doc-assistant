/** Sans majuscules ni accents, comme la recherche du serveur : « resume » trouve « Résumé ». */
export const foldText = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
