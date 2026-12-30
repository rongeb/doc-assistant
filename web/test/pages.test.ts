import { flushPromises } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { useSession } from '../src/composables/useSession.ts'
import { setLocale } from '../src/i18n.ts'
import DocumentsPage from '../src/pages/DocumentsPage.vue'
import RevisionPage from '../src/pages/RevisionPage.vue'
import { category, choose, deferred, failure, json, mockApi, noContent, render, t } from './helpers.ts'

const lists = { 'GET /api/revisions': () => json([]), 'GET /api/documents': () => json([]), 'GET /api/collections/all': () => json([category('general'), category('Java')]) }
const isDisabled = (b: { attributes: (name: string) => string | undefined }) => b.attributes('disabled') !== undefined

/** Répond à chaque appel par la réponse suivante. */
const inTurn = (...replies: Response[]) => () => replies.shift()!

describe('dépôt d\'un document', () => {
  async function page(routes: Parameters<typeof mockApi>[0]) {
    const api = mockApi({ ...lists, ...routes })
    const view = render(DocumentsPage)
    await flushPromises()
    return { ...view, api, alert: () => view.wrapper.find('[role=alert]') }
  }
  async function chooseFile({ wrapper }: Awaited<ReturnType<typeof page>>) {
    const input = wrapper.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [new File(['x'], 'a.html')], configurable: true })
    await input.trigger('change')
    await flushPromises()
  }

  it.each([
    ['en', 'TOO_COMPLEX', 422, 'takes too long to process'],
    ['fr', 'TOO_COMPLEX', 422, 'trop long à traiter'],
    ['en', 'SERVER_BUSY', 503, 'busy with other documents'],
    ['fr', 'SERVER_BUSY', 503, 'traite déjà d\'autres documents'],
  ] as const)('[%s] explique le refus %s', async (locale, code, status, expected) => {
    setLocale(locale)
    const view = await page({ 'POST /api/revisions?collection=general': () => failure(code, status) })
    await chooseFile(view)
    await view.wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(view.alert().text()).toContain(expected)
  })

  it('texte trop long : le message cite les nombres dans la langue choisie', async () => {
    setLocale('fr')
    const view = await page({
      'POST /api/revisions?collection=general': () => json({ error: 'TEXT_TOO_LONG', params: { length: 2863807, max: 500000 } }, 422),
    })
    await chooseFile(view)
    await view.wrapper.get('form').trigger('submit')
    await flushPromises()
    expect(view.alert().text().replace(/\s/g, ' ')).toContain('Ce document contient 2 863 807 caractères, pour 500 000 au maximum.')
  })

  it('le fichier : bloqué pendant la conversion, puis on peut réessayer après un refus', async () => {
    const first = deferred<Response>()
    let attempts = 0
    const view = await page({ 'POST /api/revisions?collection=general': () => (attempts++ ? json({ id: 'r1' }, 201) : first.promise) })
    await chooseFile(view)
    const [form] = view.wrapper.findAll('form')
    await form!.trigger('submit')
    expect(isDisabled(view.button(t('upload.send')))).toBe(true)

    first.resolve(failure('TOO_COMPLEX', 422))
    await flushPromises()
    expect(view.alert().exists()).toBe(true)
    expect(isDisabled(view.button(t('upload.send')))).toBe(false)

    await form!.trigger('submit')
    await flushPromises()
    expect(attempts).toBe(2)
    expect(view.alert().exists()).toBe(false)
  })

  it('le lien : l\'adresse reste dans le champ après un refus, et l\'on peut réessayer', async () => {
    const view = await page({ 'POST /api/revisions/from-url': inTurn(failure('SERVER_BUSY', 503), json({ id: 'r1' }, 201)) })
    const url = view.field(t('pageImport.url'))
    await url.setValue('https://example.test/')
    const form = view.wrapper.findAll('form')[1]!
    await form.trigger('submit')
    await flushPromises()
    expect(view.alert().text()).toBe(t('errors.SERVER_BUSY'))
    expect((url.element as HTMLInputElement).value).toBe('https://example.test/')
    expect(isDisabled(view.button(t('pageImport.send')))).toBe(false)
    await form.trigger('submit')
    await flushPromises()
    expect(view.api.names().filter((n) => n.startsWith('POST'))).toHaveLength(2)
    expect(view.alert().exists()).toBe(false)
  })

  it('un nouveau document va dans la catégorie choisie', async () => {
    const view = await page({ 'POST /api/revisions/from-url': () => json({ id: 'r1' }, 201) })
    await choose(view, t('categories.label'), 'Java')
    await view.field(t('pageImport.url')).setValue('https://example.test/')
    await view.wrapper.findAll('form')[1]!.trigger('submit')
    await flushPromises()
    expect(view.api.calls.at(-1)!.body).toEqual({ url: 'https://example.test/', collection: 'Java' })
  })
})

describe('validation d\'un document', () => {
  it('un découpage trop long s\'explique, et la décision reste possible', async () => {
    const revision = {
      id: 'r1', documentId: 'd', title: 'Rates', status: 'submitted', alertCount: 0, authorId: 'u2', authorName: 'B', updatedAt: '2026-03-05T12:00:00Z',
      lockVersion: 2, markdown: '## Rates', alerts: [], sourceName: null, sourceText: null, reviewerName: null, rejectionReason: null, events: [],
      meta: { title: 'Rates', collection: 'c', document_type: 'd', tags: [], synonyms: [], related_references: [] },
    }
    const api = mockApi({
      'GET /api/auth/session': () => json({ user: { id: 'u1', email: 'a@x.test', name: 'A', role: 'admin' }, providers: [], passwordReset: false }),
      'GET /api/revisions/r1': () => json(revision),
      'GET /api/collections/all': () => json([]),
      'POST /api/revisions/r1/approve': inTurn(failure('TOO_COMPLEX', 422), noContent()),
    })
    await useSession().load()
    const { wrapper, button } = render(RevisionPage, { id: 'r1' })
    await flushPromises()
    await button(t('review.approve')).trigger('click')
    await flushPromises()
    expect(wrapper.text()).toContain(t('errors.TOO_COMPLEX'))
    expect(isDisabled(button(t('review.approve')))).toBe(false)
    await button(t('review.approve')).trigger('click')
    await flushPromises()
    expect(api.names().filter((n) => n.endsWith('/approve'))).toHaveLength(2)
    expect(wrapper.text()).not.toContain(t('errors.TOO_COMPLEX'))
  })
})
