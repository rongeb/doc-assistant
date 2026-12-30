import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import QualityLauncher from '../src/components/QualityLauncher.vue'
import QualityReport from '../src/components/QualityReport.vue'
import ReferenceQuestionForm from '../src/components/ReferenceQuestionForm.vue'
import { useQualityChecks } from '../src/composables/useQualityChecks.ts'
import { setLocale } from '../src/i18n.ts'
import QualityPage from '../src/pages/QualityPage.vue'
import type { Check, ReferenceQuestion, Result, VisitorQuestion } from '../src/services/quality.ts'
import { choose, clickInDialog, deferred, dialog, failure, json, mockApi, noContent, render, t, withSetup } from './helpers.ts'

const question = (fields: Partial<ReferenceQuestion> = {}): ReferenceQuestion =>
  ({ id: 'q1', locale: 'fr', question: 'Durée du prêt ?', collection: null, expectedPassages: ['rules#2.1'], mustContain: [], mustNotContain: [], ...fields })
const result = (fields: Partial<Result> = {}): Result => ({
  questionId: 'q1', locale: 'fr', question: 'Durée du prêt ?', expectedPassages: ['rules#2.1'], rank: 1, provided: [], answer: null, problems: [], ...fields,
})
const check = (fields: Partial<Check> = {}): Check => ({
  id: 'c1', mode: 'search', status: 'done', total: 1, checked: 1, passed: 1, startedAt: '2026-01-01T10:00:00Z', startedBy: 'Ada',
  results: [result()], comparison: null, ...fields,
})
const isDisabled = (b: { attributes: (name: string) => string | undefined }) => b.attributes('disabled') !== undefined

describe('suivi des contrôles', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const running = check({ status: 'running', total: 2, results: [] })

  it('ouvre le dernier rapport, et ne redemande rien si tout est terminé', async () => {
    const api = mockApi({ 'GET /api/quality/checks': () => json([check(), check({ id: 'c0' })]), 'GET /api/quality/checks/c1': () => json(check()) })
    const { result: r } = withSetup(useQualityChecks)
    await flushPromises()
    expect(r.report.value?.id).toBe('c1')
    await vi.advanceTimersByTimeAsync(10_000)
    expect(api.calls).toHaveLength(2)
  })

  it('suit un contrôle lancé jusqu\'à sa fin, malgré une coupure', async () => {
    const list = [() => json([]), () => json([running]), () => { throw new Error('coupure') }, () => json([check()])]
    mockApi({
      'GET /api/quality/checks': () => list.shift()!(), 'POST /api/quality/checks': () => json({ id: 'c1' }, 202),
      'GET /api/quality/checks/c1': () => json(list.length ? running : check()),
    })
    const { result: r } = withSetup(useQualityChecks)
    await flushPromises()
    expect(r.report.value).toBeNull()
    await r.start('search')
    expect(r.current.value?.id).toBe('c1')
    await vi.advanceTimersByTimeAsync(1500)
    expect(r.current.value?.id).toBe('c1')
    await vi.advanceTimersByTimeAsync(1500)
    expect(r.current.value).toBeUndefined()
    expect(r.report.value?.status).toBe('done')
    expect(list).toHaveLength(0)
  })

  it('ne demande plus rien une fois la page quittée', async () => {
    const api = mockApi({ 'GET /api/quality/checks': () => json([running]), 'GET /api/quality/checks/c1': () => json(running) })
    const { unmount } = withSetup(useQualityChecks)
    await flushPromises()
    unmount()
    await vi.advanceTimersByTimeAsync(5000)
    expect(api.calls).toHaveLength(2)
  })

  it('un rapport demandé pendant un rafraîchissement n\'est pas remplacé par l\'ancien', async () => {
    const slow = deferred<Response>()
    let first = true
    mockApi({
      'GET /api/quality/checks': () => json([running, check({ id: 'c0' })]), 'GET /api/quality/checks/c0': () => json(check({ id: 'c0' })),
      'GET /api/quality/checks/c1': () => (first ? (first = false, json(running)) : slow.promise),
    })
    const { result: r } = withSetup(useQualityChecks)
    await flushPromises()
    await vi.advanceTimersByTimeAsync(1500)
    await r.open('c0')
    slow.resolve(json(running))
    await flushPromises()
    expect(r.report.value?.id).toBe('c0')
  })
})

describe('lancement', () => {
  it('annonce le nombre de réponses payantes, et laisse de côté le hors sujet du contrôle rapide', async () => {
    const view = render(QualityLauncher, { questions: [question(), question({ id: 'q2', expectedPassages: [] })], disabled: false })
    expect(view.text()).toContain('1 question to check')
    expect(view.text()).toContain('Up to 2 answers written by the AI')
    await view.button(t('quality.modes.full.start')).trigger('click')
    expect(view.emitted('start')).toEqual([['full']])
  })

  it('sans question utilisable, le bouton est bloqué', () => {
    const view = render(QualityLauncher, { questions: [question({ expectedPassages: [] })], disabled: false })
    expect(isDisabled(view.button(t('quality.modes.search.start')))).toBe(true)
    expect(isDisabled(view.button(t('quality.modes.full.start')))).toBe(false)
  })
})

describe('rapport', () => {
  const report = (fields: Partial<Check>) => render(QualityReport, { check: check(fields), pending: false, passageLabel: (key: string) => `<${key}>` })

  it('explique chaque échec, avec une piste, et repère les nouveaux', () => {
    const view = report({
      mode: 'full', comparison: { broken: ['q1'], fixed: [] },
      results: [result({ problems: [{ code: 'missingWords', words: ['21 jours'] }], answer: 'Oui [ref:E1].' }), result({ questionId: 'q2' })],
    })
    expect(view.text()).toContain('1 question out of 2 passes')
    expect(view.text()).toContain('1 new failure since the previous check')
    expect(view.text()).toContain(t('quality.newFailure'))
    expect(view.text()).toContain('Missing from the answer: “21 jours”')
    expect(view.text()).toContain(t('quality.hints.missingWords'))
    expect(view.text()).toContain('<rules#2.1>')
    expect(view.text()).toContain('Oui [E1].')
  })

  it('en français, avec les accords', () => {
    setLocale('fr')
    expect(report({}).text()).toContain('1 question sur 1 trouve le bon passage')
  })

  it('une panne ne compte ni comme un échec, ni comme un succès', () => {
    const view = report({ results: [result(), result({ questionId: 'q2', problems: [{ code: 'error', words: [] }] })] })
    expect(view.text()).toContain('1 question out of 1 finds the right passage')
    expect(view.text()).toContain('1 question could not be checked')
    expect(view.wrapper.find(`ul[aria-label="${t('quality.failures')}"]`).exists()).toBe(false)
  })

  it('en cours : avancement et arrêt ; interrompu : la cause probable', async () => {
    const view = report({ status: 'running', total: 5, checked: 2 })
    expect(view.text()).toContain('2 of 5 questions checked')
    expect(view.text()).not.toContain('out of')
    await view.button(t('quality.stop')).trigger('click')
    expect(view.emitted('stop')).toHaveLength(1)
    expect(report({ status: 'failed', results: [] }).text()).toContain(t('quality.abortedHint'))
  })
})

describe('formulaire d\'une question', () => {
  const form = (initial = question(), editing = true) =>
    render(ReferenceQuestionForm, { initial, editing, pending: false, passages: [{ key: 'rules#1', documentId: 'rules', collection: 'example', title: 'Règles', heading: '1 Inscription' }] })

  it('un élément par ligne : les virgules sont conservées', async () => {
    const view = form()
    await view.field(t('quality.mustContain')).setValue(' 1,5 € \n\n21 jours')
    await view.wrapper.get('form').trigger('submit')
    const { id: _, ...fields } = question()
    expect(view.emitted('save')).toEqual([[{ ...fields, mustContain: ['1,5 €', '21 jours'] }]])
  })

  it('exige un passage, sauf pour une question hors sujet', async () => {
    const view = form(question({ expectedPassages: [] }), false)
    expect(isDisabled(view.button(t('quality.add')))).toBe(true)
    await view.wrapper.get('button[role=checkbox]').trigger('click')
    expect(isDisabled(view.button(t('quality.add')))).toBe(false)
    await view.wrapper.get('form').trigger('submit')
    expect(view.emitted('save')[0]).toMatchObject([{ expectedPassages: [] }])
  })

  it('un passage qui n\'est plus publié reste affiché', () => {
    expect(form().text()).toContain('rules#2.1 (no longer published)')
  })
})

const visitorQuestion = (fields: Partial<VisitorQuestion> = {}): VisitorQuestion =>
  ({ question: 'Où garer mon vélo ?', locale: 'fr', collection: 'Java', goodRatings: 0, badRatings: 1, askedAt: '2026-01-02T10:00:00Z', ...fields })

describe('page', () => {
  const routes = {
    'GET /api/quality/checks': () => json([]), 'GET /api/quality/questions': () => json([question()]),
    'GET /api/quality/visitor-questions?limit=50': () => json({ items: [visitorQuestion()], hasMore: false }),
    'GET /api/quality/passages': () => json([{ key: 'rules#2.1', documentId: 'rules', collection: 'example', title: 'Règles', heading: '2.1 Durée' }]),
  }
  async function page(extra: Parameters<typeof mockApi>[0] = {}) {
    const api = mockApi({ ...routes, ...extra })
    const view = render(QualityPage)
    await flushPromises()
    return { ...view, api }
  }

  it('le contrôle se lance dès le haut de la page ; le guide reste replié', async () => {
    const view = await page()
    expect(view.wrapper.get('details').attributes('open')).toBeUndefined()
    expect(view.text().indexOf(t('quality.launch'))).toBeLessThan(view.text().indexOf(t('quality.description')))
  })

  it('un refus garde le formulaire et la saisie', async () => {
    const view = await page({ 'PUT /api/quality/questions/q1': () => failure('UNKNOWN_QUESTION', 404) })
    await view.button(t('documents.edit')).trigger('click')
    await view.field(t('quality.question')).setValue('Nouvelle question ?')
    await view.wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(view.wrapper.get('[role=alert]').text()).toBe(t('errors.UNKNOWN_QUESTION'))
    expect((view.field(t('quality.question')).element as HTMLInputElement).value).toBe('Nouvelle question ?')
  })

  it('reprend la question d\'un visiteur ; ne supprime qu\'après confirmation', async () => {
    const view = await page({ 'DELETE /api/quality/questions/q1': () => noContent() })
    await view.button(t('quality.follow')).trigger('click')
    expect((view.field(t('quality.question')).element as HTMLInputElement).value).toBe('Où garer mon vélo ?')
    expect(view.field(t('categories.label')).text(), 'dans la catégorie du visiteur').toBe('Java')

    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    expect(dialog()!.textContent).toContain(t('quality.deleteHint'))
    await clickInDialog(t('documents.cancel'))
    expect(dialog()).toBeNull()
    expect(view.api.names()).not.toContain('DELETE /api/quality/questions/q1')
    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    await clickInDialog(t('deletion.confirm'))
    expect(dialog()).toBeNull()
    expect(view.api.names()).toContain('DELETE /api/quality/questions/q1')
  })

  describe('questions des visiteurs', () => {
    const URL = '/api/quality/visitor-questions?limit='
    const start = (day: string) => encodeURIComponent(new Date(`${day}T00:00`).toISOString())

    it('affichent leur date et leurs avis', async () => {
      const view = await page({ [`GET ${URL}50`]: () => json({ hasMore: false, items: [
        visitorQuestion({ goodRatings: 2 }), visitorQuestion({ question: 'Horaires ?', badRatings: 0, collection: null }),
      ] }) })
      const items = view.wrapper.findAll(`ul[aria-label="${t('quality.visitors')}"] li`).map((li) => li.text().replace(/\s+/g, ' '))
      expect(items[0]).toMatch(/Où garer mon vélo \?.*Jan 2, 2026.* · Java.*2 positive ratings.*1 negative rating/)
      expect(items[1]).toContain(t('quality.notRated'))
      expect(view.hasButton(t('quality.showMore'))).toBe(false)
    })

    it('se filtrent par note et par jours, dernier jour compris, même si plus rien ne reste', async () => {
      const none = () => json({ items: [], hasMore: false })
      const both = `GET ${URL}50&rating=bad&from=${start('2026-01-02')}`
      const view = await page({ [`GET ${URL}50&rating=bad`]: none, [both]: none, [`${both}&before=${start('2026-01-06')}`]: none })
      await choose(view, t('quality.rating'), t('quality.ratings.bad'))
      expect(view.text()).toContain(t('quality.noVisitorQuestion'))
      await view.field(t('quality.from')).setValue('2026-01-02')
      await view.field(t('quality.to')).setValue('2026-01-05')
      await flushPromises()
      expect(view.api.names().at(-1)).toBe(`${both}&before=${start('2026-01-06')}`)
      expect(view.wrapper.find('[role=alert]').exists()).toBe(false)
      await view.field(t('quality.to')).setValue('')
      await flushPromises()
      expect(view.api.names().at(-1)).toBe(both)
    })

    it('« Voir plus » allonge la liste, réessaie après une panne, et un filtre repart de 50', async () => {
      let broken = true
      const view = await page({
        [`GET ${URL}50`]: () => json({ items: Array.from({ length: 50 }, (_, i) => visitorQuestion({ question: `Q${i}` })), hasMore: true }),
        [`GET ${URL}100`]: () => (broken ? failure('ERROR', 500)
          : json({ items: Array.from({ length: 60 }, (_, i) => visitorQuestion({ question: `Q${i}` })), hasMore: false })),
        [`GET ${URL}50&rating=good`]: () => json({ items: [], hasMore: false }),
      })
      const count = () => view.wrapper.findAll(`ul[aria-label="${t('quality.visitors')}"] li`).length
      const more = async () => { await view.button(t('quality.showMore')).trigger('click'); await flushPromises() }
      await more()
      expect(view.wrapper.get('[role=alert]').text()).toBe(t('errors.UNAVAILABLE'))
      expect(count(), 'la liste reste affichée').toBe(50)
      broken = false
      await more()
      expect(count()).toBe(60)
      expect(view.hasButton(t('quality.showMore'))).toBe(false)
      expect(view.wrapper.find('[role=alert]').exists()).toBe(false)
      const before = view.api.calls.length
      await choose(view, t('quality.rating'), t('quality.ratings.good'))
      expect(view.api.names().slice(before), 'une seule requête').toEqual([`GET ${URL}50&rating=good`])
    })

    it('le filtre reste en place après avoir enregistré une question reprise', async () => {
      const view = await page({
        [`GET ${URL}50&rating=bad`]: () => json({ items: [visitorQuestion()], hasMore: false }), 'PUT /api/quality/questions/q1': noContent,
      })
      await choose(view, t('quality.rating'), t('quality.ratings.bad'))
      await view.button(t('documents.edit')).trigger('click')
      await view.wrapper.get('form').trigger('submit')
      await flushPromises()
      expect(view.field(t('quality.rating')).text()).toBe(t('quality.ratings.bad'))
      expect(view.api.names().at(-1)).toBe(`GET ${URL}50&rating=bad`)
    })
  })
})
