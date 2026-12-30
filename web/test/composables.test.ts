import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { shallowRef } from 'vue'
import { useAction } from '../src/composables/useAction.ts'
import { useAssistantInfo } from '../src/composables/useAssistantInfo.ts'
import { useDateFormat } from '../src/composables/useDateFormat.ts'
import { useQuestion } from '../src/composables/useQuestion.ts'
import { useRevision } from '../src/composables/useRevision.ts'
import { setLocale, type Locale } from '../src/i18n.ts'
import { ApiError } from '../src/services/http.ts'
import { deferred, failure, json, mockApi, noContent, withSetup } from './helpers.ts'

describe('useAction', () => {
  it('suit l\'avancement et signale la réussite', async () => {
    const { pending, errorCode, run } = useAction()
    const work = deferred()
    const running = run(() => work.promise)
    expect(pending.value).toBe(true)
    work.resolve()
    expect(await running).toBe(true)
    expect(pending.value).toBe(false)
    expect(errorCode.value).toBeNull()
  })

  it('ignore une seconde action tant que la première n\'est pas finie', async () => {
    const { run } = useAction()
    const work = deferred()
    const running = run(() => work.promise)
    const second = vi.fn(async () => {})
    expect(await run(second)).toBe(false)
    expect(second).not.toHaveBeenCalled()
    work.resolve()
    await running
    expect(await run(second)).toBe(true)
  })

  it('garde le code de l\'erreur, puis l\'efface à l\'essai suivant', async () => {
    const { pending, errorCode, run } = useAction()
    expect(await run(() => Promise.reject(new ApiError('EMAIL_TAKEN')))).toBe(false)
    expect(errorCode.value).toBe('EMAIL_TAKEN')
    expect(pending.value).toBe(false)
    await run(async () => {})
    expect(errorCode.value).toBeNull()
  })

  it('une panne réseau a son propre code', async () => {
    const { errorCode, run } = useAction()
    await run(() => Promise.reject(new TypeError('Failed to fetch')))
    expect(errorCode.value).toBe('NETWORK')
  })
})

describe('useAssistantInfo', () => {
  const info = (name: string) => ({ name, description: '', suggestions: [], retentionDays: 90 })

  it('se recharge quand la langue change', async () => {
    mockApi({ 'GET /api/info?locale=en': () => json(info('Assistant')), 'GET /api/info?locale=fr': () => json(info('Assistante')) })
    const locale = shallowRef<Locale>('en')
    const { result } = withSetup(() => useAssistantInfo(locale))
    expect(result.value).toBeNull()
    await flushPromises()
    expect(result.value?.name).toBe('Assistant')
    locale.value = 'fr'
    await flushPromises()
    expect(result.value?.name).toBe('Assistante')
  })

  it('une réponse en retard n\'écrase pas la langue choisie depuis', async () => {
    const late = deferred<Response>()
    mockApi({ 'GET /api/info?locale=en': () => late.promise, 'GET /api/info?locale=fr': () => json(info('Assistante')) })
    const locale = shallowRef<Locale>('en')
    const { result } = withSetup(() => useAssistantInfo(locale))
    locale.value = 'fr'
    await flushPromises()
    late.resolve(json(info('Assistant')))
    await flushPromises()
    expect(result.value?.name).toBe('Assistante')
  })

  it('une panne ne bloque pas la page', async () => {
    mockApi({ 'GET /api/info?locale=en': () => failure('ERROR', 500) })
    const { result } = withSetup(() => useAssistantInfo(shallowRef<Locale>('en')))
    await flushPromises()
    expect(result.value).toBeNull()
  })
})

describe('useDateFormat', () => {
  it('suit la langue affichée', () => {
    const { result: format } = withSetup(useDateFormat)
    expect(format('2026-03-05T12:00:00Z')).toMatch(/Mar 5, 2026/)
    setLocale('fr')
    expect(format('2026-03-05T12:00:00Z')).toMatch(/5 mars 2026/)
  })
})

describe('useQuestion', () => {
  const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`
  const source = { id: 'E1', title: '2.1 Loan period', document: 'Library rules', url: null }

  /** Réponse que le test écrit morceau par morceau. */
  function openStream() {
    let controller!: ReadableStreamDefaultController<Uint8Array>
    const body = new ReadableStream<Uint8Array>({ start(c) { controller = c } })
    return {
      response: new Response(body),
      send: async (...parts: (string | Uint8Array)[]) => {
        for (const p of parts) controller.enqueue(typeof p === 'string' ? new TextEncoder().encode(p) : p)
        await flushPromises()
      },
      close: async () => { controller.close(); await flushPromises() },
    }
  }
  function start(locale: Locale = 'en') {
    const stream = openStream()
    const api = mockApi({ 'POST /api/questions': () => stream.response })
    const { result, unmount } = withSetup(() => useQuestion(shallowRef(locale)))
    return { ...result, stream, api, unmount }
  }

  it('affiche la réponse au fil de l\'eau, puis permet de la noter', async () => {
    const { ask, answer, sources, exchangeId, pending, stream, api } = start('fr')
    const asking = ask('How long?')
    await stream.send(event('sources', [source]), event('text', '21 '))
    expect(answer.value).toBe('21 ')
    expect(sources.value).toEqual([source])
    expect(pending.value).toBe(true)
    await stream.send(event('text', 'days'), event('done', { exchangeId: 'x1' }))
    await stream.close()
    await asking
    expect(answer.value).toBe('21 days')
    expect(exchangeId.value).toBe('x1')
    expect(pending.value).toBe(false)
    expect(api.calls[0]!.body).toMatchObject({ question: 'How long?', locale: 'fr' })
  })

  it('recolle un événement coupé en deux par le réseau, même au milieu d\'un accent', async () => {
    const { ask, answer, stream } = start()
    const asking = ask('Question')
    const bytes = new TextEncoder().encode(event('text', 'été') + event('done', { exchangeId: null }))
    const cut = bytes.indexOf(0xc3) + 1          // « é » s'écrit sur deux octets
    await stream.send(bytes.slice(0, cut))
    await stream.send(bytes.slice(cut))
    await stream.close()
    await asking
    expect(answer.value).toBe('été')
  })

  it('un message prudent remplace la réponse et retire ses sources', async () => {
    const { ask, answer, sources, stream } = start()
    const asking = ask('Question')
    await stream.send(event('sources', [source]), event('text', 'Faux'), event('replacement', 'Prudence'), event('done', { exchangeId: null }))
    await stream.close()
    await asking
    expect(answer.value).toBe('Prudence')
    expect(sources.value).toEqual([])
  })

  it('distingue une erreur annoncée d\'une réponse coupée', async () => {
    const failed = start()
    const first = failed.ask('Question')
    await failed.stream.send(event('error', { code: 'ANSWER_FAILED' }))
    await first
    expect(failed.errorCode.value).toBe('ANSWER_FAILED')

    const cut = start()
    const second = cut.ask('Question')
    await cut.stream.send(event('text', 'Début'))
    await cut.stream.close()
    await second
    expect(cut.errorCode.value).toBe('INTERRUPTED')
    expect(cut.answer.value).toBe('Début')
  })

  it('n\'envoie qu\'une question à la fois, et repart de zéro à la suivante', async () => {
    const { ask, answer, errorCode, pending, stream, api } = start()
    const asking = ask('Première')
    await ask('Deuxième')
    expect(api.calls).toHaveLength(1)
    await stream.send(event('text', 'Début'))
    await stream.close()
    await asking
    expect(errorCode.value).toBe('INTERRUPTED')

    const next = openStream()
    mockApi({ 'POST /api/questions': () => next.response })
    const again = ask('Troisième')
    expect([answer.value, errorCode.value, pending.value]).toEqual(['', null, true])
    await next.send(event('done', { exchangeId: null }))
    await next.close()
    await again
  })

  it('quitter la page annule la question, sans afficher d\'erreur', async () => {
    const api = mockApi({
      'POST /api/questions': ({ signal }) => new Promise((_, reject) => {
        signal!.addEventListener('abort', () => reject(signal!.reason))
      }),
    })
    const { result, unmount } = withSetup(() => useQuestion(shallowRef<Locale>('en')))
    const asking = result.ask('Question')
    unmount()
    await asking
    expect(api.calls[0]!.signal!.aborted).toBe(true)
    expect(result.errorCode.value).toBeNull()
    expect(result.pending.value).toBe(false)
  })
})

describe('useRevision', () => {
  const meta = { title: 'T', collection: 'c', document_type: 'd', tags: [], synonyms: [], related_references: [] }
  let lockVersion: number
  let alerts: unknown[]
  beforeEach(() => { lockVersion = 1; alerts = [] })
  const read = () => json({ id: 'r1', lockVersion, alerts, meta, markdown: 'x' })
  const bump = () => { lockVersion++; return noContent() }

  async function open(routes: Parameters<typeof mockApi>[0]) {
    const api = mockApi({ 'GET /api/revisions/r1': read, ...routes })
    const { result } = withSetup(() => useRevision('r1'))
    await flushPromises()
    return { ...result, api }
  }

  it('se charge à l\'ouverture', async () => {
    const { revision, pending } = await open({})
    expect(revision.value?.lockVersion).toBe(1)
    expect(pending.value).toBe(false)
  })

  it('soumettre enregistre d\'abord, puis utilise le nouveau numéro de version', async () => {
    const { submit, revision, api } = await open({ 'PUT /api/revisions/r1': bump, 'POST /api/revisions/r1/submit': bump })
    expect(await submit(meta, 'corrigé')).toBe(true)
    expect(api.names().slice(1)).toEqual([
      'PUT /api/revisions/r1', 'GET /api/revisions/r1', 'POST /api/revisions/r1/submit', 'GET /api/revisions/r1',
    ])
    expect(api.calls[1]!.body).toEqual({ lockVersion: 1, meta, markdown: 'corrigé' })
    expect(api.calls[3]!.body).toEqual({ lockVersion: 2 })
    expect(revision.value?.lockVersion).toBe(3)
  })

  it('relit la version même si la publication automatique échoue : elle est bien soumise', async () => {
    const { submit, errorCode, revision } = await open({ 'PUT /api/revisions/r1': bump, 'POST /api/revisions/r1/submit': () => { bump(); return failure('INDEXING_FAILED', 502) } })
    expect(await submit(meta, 'x')).toBe(false)
    expect([errorCode.value, revision.value?.lockVersion]).toEqual(['INDEXING_FAILED', 3])
  })

  it('ne soumet pas si l\'enregistrement échoue', async () => {
    const { submit, errorCode, api } = await open({ 'PUT /api/revisions/r1': () => failure('STALE_REVISION') })
    expect(await submit(meta, 'x')).toBe(false)
    expect(errorCode.value).toBe('STALE_REVISION')
    expect(api.names()).not.toContain('POST /api/revisions/r1/submit')
  })

  it.each([[0, false], [2, true]])('avec %i alerte(s), valider envoie acceptAlerts = %s', async (count, acceptAlerts) => {
    alerts = Array.from({ length: count }, () => ({ code: 'noHeading', params: {} }))
    const { approve, api } = await open({ 'POST /api/revisions/r1/approve': bump })
    await approve()
    expect(api.calls[1]!.body).toEqual({ lockVersion: 1, acceptAlerts })
  })

  it('refuser envoie le motif', async () => {
    const { reject, api } = await open({ 'POST /api/revisions/r1/reject': bump })
    await reject('Montant faux')
    expect(api.calls[1]!.body).toEqual({ lockVersion: 1, reason: 'Montant faux' })
  })

  it('après une suppression, ne recharge pas ce qui n\'existe plus', async () => {
    const { remove, api } = await open({ 'DELETE /api/revisions/r1': noContent })
    expect(await remove()).toBe(true)
    expect(api.names()).toEqual(['GET /api/revisions/r1', 'DELETE /api/revisions/r1'])
  })
})

describe('useSession', () => {
  const admin = { id: 'u1', email: 'a@x.test', name: 'A', role: 'admin' }
  const session = (user: unknown) => json({ user, providers: ['google'], passwordReset: true })

  // La session est partagée par toute l'application : chaque test repart de modules neufs
  async function fresh() {
    vi.resetModules()
    const { useSession } = await import('../src/composables/useSession.ts')
    const http = await import('../src/services/http.ts')
    return { ...useSession(), useSession, http }
  }

  it('n\'est demandée qu\'une fois, et partagée', async () => {
    const api = mockApi({ 'GET /api/auth/session': () => session(admin) })
    const { load, user, useSession } = await fresh()
    await Promise.all([load(), load(), useSession().load()])
    expect(api.calls).toHaveLength(1)
    expect(user.value?.email).toBe('a@x.test')
    expect(useSession().user.value).toEqual(user.value)
  })

  it('un chargement raté peut être retenté', async () => {
    let up = false
    mockApi({ 'GET /api/auth/session': () => (up ? session(admin) : failure('ERROR', 500)) })
    const { load, user } = await fresh()
    await load()
    expect(user.value).toBeNull()
    up = true
    await load()
    expect(user.value?.name).toBe('A')
  })

  it('connexion puis déconnexion', async () => {
    mockApi({
      'GET /api/auth/session': () => session(null), 'POST /api/auth/login': () => json(admin), 'POST /api/auth/logout': noContent,
    })
    const { login, logout, user, session: current } = await fresh()
    await login('a@x.test', 'secret')
    expect(user.value?.role).toBe('admin')
    await logout()
    expect(user.value).toBeNull()
    expect(current.value?.providers).toEqual(['google'])
  })

  it('une déconnexion manquée laisse la session affichée', async () => {
    mockApi({ 'GET /api/auth/session': () => session(admin), 'POST /api/auth/logout': () => failure('ERROR', 500) })
    const { load, logout, user } = await fresh()
    await load()
    await expect(logout()).rejects.toMatchObject({ code: 'UNAVAILABLE' })
    expect(user.value).not.toBeNull()
  })

  it('une session refusée par le serveur se ferme partout ; un simple refus de droit, non', async () => {
    let error = 'FORBIDDEN'
    mockApi({ 'GET /api/auth/session': () => session(admin), 'GET /api/users': () => failure(error, 401) })
    const { load, user, http } = await fresh()
    await load()
    await expect(http.call('/api/users')).rejects.toMatchObject({ code: 'FORBIDDEN' })
    expect(user.value).not.toBeNull()
    error = 'UNAUTHENTICATED'
    await expect(http.call('/api/users')).rejects.toMatchObject({ code: 'UNAUTHENTICATED' })
    expect(user.value).toBeNull()
  })
})
