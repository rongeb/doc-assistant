/** Le jeton est placé après # : le navigateur ne l'envoie ni au serveur web ni au site suivant. */
export const accountUrl = (publicUrl: string, token: string) => `${publicUrl}/activate#${token}`
