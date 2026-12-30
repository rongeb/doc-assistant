import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import AutoApproveSetting from '../src/components/AutoApproveSetting.vue'
import DocumentTabs from '../src/components/DocumentTabs.vue'
import PublishedList from '../src/components/PublishedList.vue'
import SearchResults from '../src/components/SearchResults.vue'
import { useDocumentSearch } from '../src/composables/useDocumentSearch.ts'
import { useSession } from '../src/composables/useSession.ts'
import RevisionPage from '../src/pages/RevisionPage.vue'
import SearchPage from '../src/pages/SearchPage.vue'
import type { SearchFilters } from '../src/services/documents.ts'
import { category, choose, clickInDialog, deferred, dialog, failure, json, mockApi, noContent, render, t, withSetup } from './helpers.ts'

const document_ = (id: string, fields = {}) => ({ id, title: id, collection: 'general', status: 'approved', versionCount: 1, updatedAt: '2026-03-05T12:00:00Z', ...fields })
const revision = (id: string, status: string) => ({ id, documentId: id, title: id, status, alertCount: 0, authorId: 'u1', authorName: 'Ada', updatedAt: '2026-03-05T12:00:00Z' })

/** Session de la personne, et réseau simulé pour la suite. */
async function as(role: 'admin' | 'contributor', routes: Parameters<typeof mockApi>[0] = {}, autoApprove = false) {
  const user = { id: 'u1', email: 'a@x.test', name: 'Ada', role, autoApprove }
  mockApi({ 'GET /api/auth/session': () => json({ user, providers: [], passwordReset: false }), 'POST /api/auth/login': () => json(user) })
  await useSession().load()
  await useSession().login('a@x.test', 'x')          // la session est partagée entre les tests : celle-ci la remplace
  return mockApi(routes)
}

describe('onglets', () => {
  const revisions = [revision('r1', 'submitted'), revision('r2', 'draft'), revision('r3', 'archived')]
  const tabs = (props = {}) => render(DocumentTabs, { revisions, documents: [document_('d')], isAdmin: true, ...props })
  const names = (view: ReturnType<typeof render>) => view.wrapper.findAll('[role=tab]').map((tab) => tab.text())
  const selected = (view: ReturnType<typeof render>) => view.wrapper.get('[role=tab][aria-selected=true]').text()

  it('trois onglets avec leur nombre ; ce qui attend une décision passe d\'abord', async () => {
    const view = tabs()
    await flushPromises()
    expect(names(view)).toEqual([`${t('documents.toReview')}1`, `${t('documents.published')}1`, `${t('documents.history')}2`])
    expect(selected(view)).toContain(t('documents.toReview'))
    expect(view.wrapper.findAll('[role=tabpanel] li')).toHaveLength(1)
  })

  it('rien à valider : les documents publiés ; un contributeur a deux onglets', async () => {
    const nothing = tabs({ revisions: [revision('r2', 'draft')] })
    await flushPromises()
    expect(selected(nothing)).toContain(t('documents.published'))
    const contributor = tabs({ isAdmin: false })
    await flushPromises()
    expect(names(contributor)).toEqual([`${t('documents.published')}1`, `${t('documents.mine')}3`])
  })

  it('le choix d\'un onglet survit à un rechargement de la liste', async () => {
    const view = tabs()
    await flushPromises()
    await view.wrapper.findAll('[role=tab]')[2]!.trigger('mousedown', { button: 0 })
    await flushPromises()
    expect(selected(view)).toContain(t('documents.history'))
    await view.wrapper.setProps({ revisions: [...revisions] })
    expect(selected(view)).toContain(t('documents.history'))
  })
})

describe('documents publiés', () => {
  const documents = [document_('Récif d\'été', { collection: 'Marine' }), document_('Rates'), document_('Old rates', { status: 'archived' })]
  const shown = (view: ReturnType<typeof render>) => view.wrapper.findAll('li p:first-child').map((p) => p.text())

  it('filtre par titre, sans accents ni majuscules, et par catégorie', async () => {
    await as('contributor')
    const view = render(PublishedList, { documents })
    await view.field(t('documents.searchTitle')).setValue('ETE recif')
    expect(shown(view)).toEqual(['Récif d\'été'])
    await view.field(t('documents.searchTitle')).setValue('')
    await choose(view, t('categories.label'), 'General')
    expect(shown(view)).toEqual(['Rates', 'Old rates'])
    await view.field(t('documents.searchTitle')).setValue('recif')
    expect(view.text()).toContain(t('documents.noMatch'))
  })

  it('un contributeur propose une version ; il n\'archive ni ne supprime', async () => {
    await as('contributor')
    const { hasButton } = render(PublishedList, { documents: [documents[1]] })
    expect([hasButton(t('documents.edit')), hasButton(t('documents.replace'))]).toEqual([true, true])
    expect([hasButton(t('documents.archive')), hasButton(t('review.delete'))]).toEqual([false, false])
  })

  it.each([['approved', 'archive', true], ['archived', 'restore', false]] as const)('un administrateur, document %s : %s', async (status, action, archived) => {
    const api = await as('admin', { 'POST /api/documents/archive': noContent })
    const view = render(PublishedList, { documents: [document_('d', { status })] })
    await view.button(t(`documents.${action}`)).trigger('click')
    await flushPromises()
    expect(api.calls[0]!.body).toEqual({ documentId: 'd', archived })
    expect(view.emitted('changed')).toHaveLength(1)
  })

  it('ne supprime qu\'après confirmation, en rappelant qu\'on peut archiver', async () => {
    const api = await as('admin', { 'POST /api/documents/delete': noContent, 'POST /api/documents/archive': noContent })
    const view = render(PublishedList, { documents: [document_('d', { versionCount: 3 })] })
    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    expect(api.calls).toHaveLength(0)
    expect(dialog()!.textContent).toContain(t('deletion.versions', 3))
    await clickInDialog(t('documents.cancel'))
    expect(dialog()).toBeNull()

    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    await clickInDialog(t('deletion.confirm'))
    expect(api.names()).toEqual(['POST /api/documents/delete'])
    expect(dialog()).toBeNull()
    expect(view.emitted('changed')).toHaveLength(1)
  })

  it('un échec se lit dans la fenêtre, qui reste ouverte', async () => {
    await as('admin', { 'POST /api/documents/delete': () => failure('UNKNOWN_DOCUMENT', 404) })
    const view = render(PublishedList, { documents: [document_('d')] })
    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
    await clickInDialog(t('deletion.confirm'))
    expect(dialog()!.textContent).toContain(t('errors.UNKNOWN_DOCUMENT'))
    expect(view.emitted('changed')).toEqual([])
  })
})

describe('recherche', () => {
  const found = (fields = {}) => ({
    documentId: 'd', revisionId: 'r1', title: 'Rates', source: 'rates.docx', collection: 'general', status: 'approved', authorName: null, versionCount: 1,
    updatedAt: '2026-03-05T12:00:00Z', ...fields,
  })

  describe('useDocumentSearch', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })
    const wanted = (q: string): SearchFilters => ({ q, status: null, category: null, page: 1 })

    it('attend une pause dans la frappe, et ignore une réponse dépassée', async () => {
      const slow = deferred<Response>()
      const api = mockApi({
        'GET /api/documents/search?q=&page=1': () => slow.promise,
        'GET /api/documents/search?q=rates&page=1': () => json({ total: 1, pageSize: 25, items: [found()] }),
      })
      const filters = ref(wanted(''))
      const { result, unmount } = withSetup(() => useDocumentSearch(filters))
      for (const q of ['r', 'ra', 'rates']) {
        filters.value = wanted(q)
        await vi.advanceTimersByTimeAsync(100)
      }
      expect(api.calls).toHaveLength(1)
      await vi.advanceTimersByTimeAsync(250)
      expect(api.calls).toHaveLength(2)
      expect(api.calls[0]!.signal!.aborted).toBe(true)
      slow.resolve(json({ total: 9, pageSize: 25, items: [] }))
      await vi.advanceTimersByTimeAsync(0)
      expect(result.results.value!.total).toBe(1)
      unmount()
    })
  })

  it('cherche dès l\'ouverture, puis à chaque filtre ; les pages repartent de la première', async () => {
    const page = (total: number) => () => json({ total, pageSize: 25, items: [found()] })
    const api = await as('admin', {
      'GET /api/collections/all': () => json([category('general'), category('Java')]),
      'GET /api/documents/search?q=&page=1': page(30), 'GET /api/documents/search?q=&page=2': page(30),
      'GET /api/documents/search?q=&page=1&status=rejected': page(1),
    })
    const view = render(SearchPage)
    await flushPromises()
    expect(view.text()).toContain('30 results')
    await view.button(t('search.next')).trigger('click')
    await flushPromises()
    expect(view.text()).toContain('Page 2 of 2')
    await choose(view, t('search.status'), t('status.rejected'))
    expect(api.names().at(-1)).toBe('GET /api/documents/search?q=&page=1&status=rejected')
    expect(view.hasButton(t('search.next'))).toBe(false)
  })

  it('les actions suivent l\'état : une version se lit, un document publié s\'archive', async () => {
    await as('admin')
    const results = (items: unknown[]) => render(SearchResults, { results: items })
    const draft = results([found({ status: 'draft', authorName: 'Ada' })])
    expect(draft.text()).toContain('General · rates.docx · Ada')
    expect([draft.hasButton(t('search.open')), draft.hasButton(t('documents.archive'))]).toEqual([true, false])
    const published = results([found({ revisionId: null })])
    expect([published.hasButton(t('search.open')), published.hasButton(t('documents.archive'))]).toEqual([false, true])
  })
})

describe('approbation automatique', () => {
  it('le réglage est rappelé, et ne change que si le serveur l\'accepte', async () => {
    let accepted = false
    const api = await as('admin', { 'PUT /api/auth/auto-approve': () => (accepted ? noContent() : failure('FORBIDDEN', 403)) })
    const view = render(AutoApproveSetting)
    const toggle = view.wrapper.get('[role=switch]')
    expect(toggle.attributes('aria-checked')).toBe('false')
    await toggle.trigger('click')
    await flushPromises()
    expect(view.text()).toContain(t('errors.FORBIDDEN'))
    expect(toggle.attributes('aria-checked')).toBe('false')
    accepted = true
    await toggle.trigger('click')
    await flushPromises()
    expect(api.calls.at(-1)!.body).toEqual({ enabled: true })
    expect(toggle.attributes('aria-checked')).toBe('true')
  })

  async function page(fields: Record<string, unknown>, autoApprove = true, remove: Response = noContent()) {
    let state = {
      ...revision('r1', 'draft'), lockVersion: 1, markdown: '## Rates', alerts: [], sourceName: null, sourceText: null, reviewerName: null, rejectionReason: null, events: [],
      meta: { title: 'Rates', collection: 'general', document_type: 'd', tags: [], synonyms: [], related_references: [] }, ...fields,
    }
    const api = await as('admin', {
      'GET /api/collections/all': () => json([]), 'GET /api/revisions/r1': () => json(state), 'PUT /api/revisions/r1': noContent,
      'DELETE /api/revisions/r1': () => remove,
      'POST /api/revisions/r1/submit': () => { state = { ...state, status: 'approved', lockVersion: 2 }; return noContent() },
    }, autoApprove)
    const view = render(RevisionPage, { id: 'r1' })
    await flushPromises()
    return { ...view, api }
  }
  const DELETE = 'DELETE /api/revisions/r1'
  async function askToDelete(view: Awaited<ReturnType<typeof page>>) {
    await view.button(t('review.delete')).trigger('click')
    await flushPromises()
  }

  it('un brouillon ne se supprime qu\'après confirmation ; annuler garde la saisie', async () => {
    const view = await page({})
    await view.field(t('fields.title')).setValue('Titre corrigé')
    await askToDelete(view)
    expect(dialog()!.textContent).toContain(t('review.deleteHint'))
    await clickInDialog(t('documents.cancel'))
    expect(dialog()).toBeNull()
    expect(view.api.names()).not.toContain(DELETE)
    expect((view.field(t('fields.title')).element as HTMLInputElement).value).toBe('Titre corrigé')

    await askToDelete(view)
    await clickInDialog(t('deletion.confirm'))
    expect(view.api.names()).toContain(DELETE)
    expect(view.wrapper.vm.$router.currentRoute.value.path).toBe('/documents')
  })

  it('une suppression refusée ferme la fenêtre et s\'explique dans la page', async () => {
    const view = await page({}, true, failure('STALE_REVISION'))
    await askToDelete(view)
    await clickInDialog(t('deletion.confirm'))
    expect(dialog()).toBeNull()
    expect(view.text()).toContain(t('errors.STALE_REVISION'))
  })

  it('soumettre publie, et le dit avant comme après', async () => {
    const view = await page({})
    await view.button(t('review.submitAndPublish')).trigger('submit')
    await flushPromises()
    expect(view.text()).toContain(t('quality.published'))
  })

  it.each([
    ['option éteinte', {}, false], ['une alerte', { alerts: [{ code: 'noHeading', params: {} }] }, true], ['le dépôt d\'un autre', { authorId: 'u2' }, true],
  ])('%s : soumettre demande une validation', async (_name, fields, autoApprove) => {
    expect((await page(fields, autoApprove)).hasButton(t('review.submit'))).toBe(true)
  })
})
