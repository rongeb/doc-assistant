import createError from '@fastify/error'

// Défauts du fichier lui-même : l'interface en traduit le code
export const ScannedPdf = createError('SCANNED_PDF', 'PDF without text: scanned document, run OCR first', 422)
export const EmptyFile = createError('EMPTY_FILE', 'No text found in this file', 422)
export const UnreadableFile = createError('UNREADABLE_FILE', 'Unreadable file', 422)
export const TooComplex = createError('TOO_COMPLEX', 'This document takes too long to process', 422)

/** Au-delà, personne ne relit sérieusement un document, et l'éditeur devient lent. */
export const MAX_TEXT_LENGTH = 500_000
const TextTooLong = createError('TEXT_TOO_LONG', 'Text of %s characters: %s at most', 422)
/** L'interface reprend `params` dans son message. */
export function checkTextLength({ length }: string): void {
  if (length > MAX_TEXT_LENGTH) throw Object.assign(new TextTooLong(length, MAX_TEXT_LENGTH), { params: { length, max: MAX_TEXT_LENGTH } })
}

export const ServerBusy = createError('SERVER_BUSY', 'Too many documents are being processed', 503)

// Import d'une page par son lien
export const PageRefused = createError('PAGE_REFUSED', 'Only public http or https addresses are accepted', 422)
export const PageUnreachable = createError('PAGE_UNREACHABLE', 'The page could not be downloaded', 422)
export const NotAWebPage = createError('NOT_A_WEB_PAGE', 'This address does not lead to an HTML page', 422)
export const PageTooLarge = createError('PAGE_TOO_LARGE', 'Page too large', 422)
