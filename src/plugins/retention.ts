import fp from 'fastify-plugin'
import { deleteOldExchanges } from '../db/exchanges.ts'

const DAY_MS = 24 * 60 * 60 * 1000

/** Prochain passage, en millisecondes. Compté depuis une date fixe : redémarrer le serveur ne décale pas le calendrier. */
export function nextCleanup(now: number, everyDays: number, timeUtc: string): number {
  const [hours, minutes] = timeUtc.split(':').map(Number) as [number, number]
  const time = (hours * 60 + minutes) * 60_000
  const period = everyDays * DAY_MS
  return time + (Math.floor((now - time) / period) + 1) * period
}

/** Supprime les questions trop anciennes à l'heure prévue, et au démarrage si le serveur était arrêté à cette heure-là. */
export default fp(async function retention(app) {
  const { db, log, config: { QUESTION_RETENTION_DAYS: days, QUESTION_CLEANUP_EVERY_DAYS: everyDays, QUESTION_CLEANUP_TIME_UTC: timeUtc } } = app
  if (!days) return
  let current: Promise<void> | undefined
  let timer: NodeJS.Timeout | undefined

  async function clean() {
    try {
      const count = await deleteOldExchanges(db, days)
      if (count) log.info({ count, days }, 'Old questions deleted')
    } catch (err) {
      log.error({ err }, 'Old questions not deleted')          // nouvel essai au prochain passage
    }
  }
  function schedule() {
    const now = Date.now()
    const next = nextCleanup(now, everyDays, timeUtc)
    // Une minuterie ne dépasse pas 24 jours : on refait le point au moins une fois par jour
    timer = setTimeout(() => {
      if (Date.now() >= next) current = clean()
      schedule()
    }, Math.min(next - now, DAY_MS)).unref()
  }

  // Sans l'attendre : le serveur répond déjà
  app.addHook('onListen', async () => {
    current = clean()
    schedule()
  })
  app.addHook('onClose', async () => {
    clearTimeout(timer)
    await current
  })
}, { name: 'retention', dependencies: ['database'], decorators: { fastify: ['config'] } })
