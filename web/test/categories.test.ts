import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import ReferenceQuestionForm from '../src/components/ReferenceQuestionForm.vue'
import AssistantPage from '../src/pages/AssistantPage.vue'
import CategoriesPage from '../src/pages/CategoriesPage.vue'
import RevisionPage from '../src/pages/RevisionPage.vue'
import type { PublishedPassage, QuestionFields } from '../src/services/quality.ts'
import { category, choose, clickInDialog, dialog, failure, json, mockApi, noContent, openMenu, render, t } from './helpers.ts'

describe('choix de la catégorie par le visiteur', () => {
  const stream = 'event: sources\ndata: []\n\nevent: text\ndata: "Oui"\n\nevent: done\ndata: {"exchangeId":null}\n\n'
  async function page(collections: () => Response, retentionDays = 90) {
    const api = mockApi({
      'GET /api/collections': collections, 'GET /api/info?locale=en': () => json({ name: 'A', description: 'D', suggestions: ['How long?'], retentionDays }),
      'POST /api/questions': () => new Response(stream),
    })
    const view = render(AssistantPage)
    await flushPromises()
    const ask = async () => {
      await view.button('How long?').trigger('click')
      await flushPromises()
      return api.calls.at(-1)!.body
    }
    return { ...view, ask }
  }
  const three = () => json(['Java', 'TypeScript', 'general'])
  const hasMenu = (view: ReturnType<typeof render>) => view.text().includes(t('categories.label'))

  it('la durée de conservation des questions est annoncée', async () => {
    expect((await page(three)).text()).toContain('kept with its answer for 90 days, then deleted.')
    expect((await page(three, 1)).text()).toContain('for 1 day, then deleted.')
    const unlimited = (await page(three, 0)).text()
    expect(unlimited).toContain(t('assistant.retentionUnlimited'))
    expect(unlimited).not.toContain('deleted')
  })

  it('« Général », choisi au départ, interroge tous les documents', async () => {
    const view = await page(three)
    expect((await openMenu(view, t('categories.label'))).map((o) => o.textContent!.trim())).toEqual(['General (all documents)', 'Java', 'TypeScript'])
    expect(await view.ask()).not.toHaveProperty('filters')
    expect(view.text()).not.toContain('Searched in category')
  })

  it('la catégorie choisie limite la recherche, est rappelée avec la réponse et retenue', async () => {
    const view = await page(three)
    await choose(view, t('categories.label'), 'Java')
    expect((await view.ask()).filters).toEqual({ collection: 'Java' })
    expect(view.text()).toContain('Searched in category: Java')
    await choose(view, t('categories.label'), 'TypeScript')
    expect(view.text(), 'la réponse affichée garde sa catégorie').toContain('Searched in category: Java')

    view.wrapper.unmount()
    const later = await page(three)
    expect((await later.ask()).filters).toEqual({ collection: 'TypeScript' })
    await choose(later, t('categories.label'), t('categories.generalAll'))
    expect(await later.ask()).not.toHaveProperty('filters')
  })

  it('un ancien choix de « Général » vaut désormais pour tous les documents', async () => {
    localStorage.setItem('category', 'general')
    const view = await page(three)
    expect(view.text()).toContain(t('categories.generalAll'))
    expect(await view.ask()).not.toHaveProperty('filters')
  })

  it.each([
    ['une seule catégorie', () => json(['Java'])], ['une catégorie disparue', () => json(['TypeScript', 'Go'])],
  ])('%s : le choix retenu ne limite pas la recherche en cachette', async (_name, collections) => {
    localStorage.setItem('category', 'Java')
    const view = await page(collections)
    expect(await view.ask()).not.toHaveProperty('filters')
  })

  it('sans choix possible, le menu n\'apparaît pas', async () => {
    expect(hasMenu(await page(() => json(['Java'])))).toBe(false)
  })

  it('une panne laisse poser la question, sans catégorie, et une trace dans la console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    localStorage.setItem('category', 'Java')
    const view = await page(() => json({}, 500))
    expect(hasMenu(view)).toBe(false)
    expect(await view.ask()).not.toHaveProperty('filters')
    expect(view.text()).toContain('Oui')
    expect(warn).toHaveBeenCalledWith('Categories not loaded', expect.anything())
  })
})

describe('catégorie d\'un document', () => {
  const revision = {
    id: 'r1', markdown: '## Rates', lockVersion: 1, title: 'Rates', status: 'draft', alerts: [], events: [], sourceText: null,
    meta: { title: 'Rates', collection: 'general', document_type: 'd', tags: [], synonyms: [], related_references: [] },
  }

  it('se choisit parmi celles qui existent, chargées une seule fois malgré un enregistrement', async () => {
    let lockVersion = 1
    const api = mockApi({
      'GET /api/collections/all': () => json([category('general'), category('Java')]),
      'GET /api/revisions/r1': () => json({ ...revision, lockVersion }),
      'PUT /api/revisions/r1': () => { lockVersion++; return noContent() },
    })
    const view = render(RevisionPage, { id: 'r1' })
    await flushPromises()
    expect(view.field(t('categories.label')).text()).toBe('General')
    await choose(view, t('categories.label'), 'Java')
    await view.button(t('review.save')).trigger('click')
    await flushPromises()
    expect(api.calls.find((c) => c.method === 'PUT')!.body.meta.collection).toBe('Java')
    expect(api.names().filter((name) => name === 'GET /api/collections/all')).toHaveLength(1)
  })
})

describe('gestion des catégories', () => {
  async function page(routes: Parameters<typeof mockApi>[0] = {}) {
    let list = [category('general', 2), category('Droit', 1), category('Java')]
    const api = mockApi({ 'GET /api/collections/all': () => json(list), ...routes })
    const view = render(CategoriesPage)
    await flushPromises()
    return { ...view, api, sent: () => api.calls.find((c) => c.method !== 'GET')!, becomes: (next: typeof list) => { list = next } }
  }

  it('« Général » ne se renomme ni ne se supprime ; chaque ligne compte ses documents', async () => {
    const view = await page()
    const [general, droit] = view.wrapper.findAll('li')
    expect(general!.text()).toBe(`General${t('categories.count', 2)}${t('categories.default')}`)
    expect(general!.find('button').exists()).toBe(false)
    expect(droit!.text()).toContain('1 document')
  })

  it('ajoute une catégorie, et garde le nom saisi si elle est refusée', async () => {
    const view = await page({ 'POST /api/collections': () => failure('COLLECTION_TAKEN') })
    const field = view.field(t('categories.new'))
    await field.setValue(' java ')
    await view.wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(view.sent().body).toEqual({ name: 'java' })
    expect(view.wrapper.get('[role=alert]').text()).toBe(t('errors.COLLECTION_TAKEN'))
    expect((field.element as HTMLInputElement).value).toBe(' java ')
  })

  it('renomme sur place, puis revient à l\'affichage', async () => {
    const view = await page({ 'PATCH /api/collections/droit': noContent })
    await view.button(t('categories.rename')).trigger('click')
    await view.field(t('categories.newName', { name: 'Droit' })).setValue('Juridique')
    view.becomes([category('general', 2), { ...category('Juridique', 1), id: 'droit' }])
    await view.wrapper.get('li form').trigger('submit')
    await flushPromises()
    expect(view.sent().body).toEqual({ name: 'Juridique' })
    expect(view.wrapper.find('li form').exists()).toBe(false)
    expect(view.text()).toContain('Juridique')
  })

  it('supprimer propose d\'abord « Général » pour ranger les documents', async () => {
    const view = await page({ 'DELETE /api/collections/droit?moveTo=general': noContent })
    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    expect(dialog()!.textContent).toContain('Droit')
    expect(dialog()!.querySelector('[role=combobox]')!.textContent!.trim()).toBe('General')
    view.becomes([category('general', 3)])
    await clickInDialog(t('categories.confirmDelete'))
    expect(view.sent().url).toContain('moveTo=general')
    expect(dialog()).toBeNull()
    expect(view.wrapper.findAll('li')).toHaveLength(1)
  })
})

describe('catégorie d\'une question de référence', () => {
  const passage = (documentId: string, collection: string): PublishedPassage => ({ key: `${documentId}#1`, documentId, collection, title: documentId, heading: '1' })
  const initial: QuestionFields = { locale: 'en', question: 'What is a type?', collection: null, expectedPassages: ['guide', 'ts#1', 'gone#1'], mustContain: [], mustNotContain: [] }
  const form = (passages: PublishedPassage[]) => render(ReferenceQuestionForm, { initial, passages, editing: true, pending: false })

  it('choisir une catégorie retire les passages des autres, qui ne pourraient pas être trouvés', async () => {
    const view = form([passage('guide', 'Java'), passage('ts', 'TypeScript'), passage('old', 'java')])
    await choose(view, t('categories.label'), 'TypeScript')
    await view.wrapper.get('form').trigger('submit')
    expect(view.emitted('save')).toEqual([[{ ...initial, collection: 'TypeScript', expectedPassages: ['ts#1', 'gone#1'] }]])
  })

  it('avec une seule catégorie, rien à choisir', () => {
    expect(form([passage('guide', 'Java'), passage('old', 'java')]).text()).not.toContain(t('categories.label'))
  })

  it('seule catégorie restante : on peut revenir à « Général » sans que le menu disparaisse', async () => {
    const view = render(ReferenceQuestionForm, { initial: { ...initial, collection: 'TypeScript' }, passages: [passage('ts', 'TypeScript')], editing: true, pending: false })
    await choose(view, t('categories.label'), t('categories.generalAll'))
    expect(view.text()).toContain(t('categories.label'))
    await view.wrapper.get('form').trigger('submit')
    expect(view.emitted('save')).toEqual([[{ ...initial, collection: null }]])
  })
})
