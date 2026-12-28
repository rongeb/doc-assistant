import { flushPromises } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import RevisionEditor from '../src/components/RevisionEditor.vue'
import ReferenceQuestionForm from '../src/components/ReferenceQuestionForm.vue'
import AssistantPage from '../src/pages/AssistantPage.vue'
import RevisionPage from '../src/pages/RevisionPage.vue'
import type { PublishedPassage, QuestionFields } from '../src/services/quality.ts'
import { json, mockApi, noContent, render, t } from './helpers.ts'

type View = ReturnType<typeof render>
/** Ouvre un menu au clavier et renvoie ses choix, affichés hors du composant. */
async function openMenu(view: View, label: string) {
  await view.field(label).trigger('keydown', { key: 'ArrowDown' })
  await flushPromises()
  return [...document.querySelectorAll<HTMLElement>('[role=option]')]
}
async function choose(view: View, label: string, name: string) {
  const option = (await openMenu(view, label)).find((o) => o.textContent!.trim() === name)
  if (!option) throw new Error(`No option « ${name} »`)
  option.focus()
  option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flushPromises()
}

describe('choix du thème par le visiteur', () => {
  const stream = 'event: sources\ndata: []\n\nevent: text\ndata: "Oui"\n\nevent: done\ndata: {"exchangeId":null}\n\n'
  async function page(collections: () => Response) {
    const api = mockApi({
      'GET /api/collections': collections, 'GET /api/info?locale=en': () => json({ name: 'A', description: 'D', suggestions: ['How long?'] }),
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
  const three = () => json(['Java', 'TypeScript', 'uncategorized'])
  const hasMenu = (view: View) => view.text().includes(t('topics.label'))

  it('par défaut, tous les thèmes ; un document non classé a un nom lisible', async () => {
    const view = await page(three)
    expect((await openMenu(view, t('topics.label'))).map((o) => o.textContent!.trim())).toEqual(['All topics', 'Java', 'TypeScript', 'Unsorted'])
    expect(await view.ask()).not.toHaveProperty('filters')
    expect(view.text()).not.toContain('Searched in topic')
  })

  it('le thème choisi limite la recherche, est rappelé avec la réponse et retenu', async () => {
    const view = await page(three)
    await choose(view, t('topics.label'), 'Java')
    expect((await view.ask()).filters).toEqual({ collection: 'Java' })
    expect(view.text()).toContain('Searched in topic: Java')
    await choose(view, t('topics.label'), 'TypeScript')
    expect(view.text(), 'la réponse affichée garde son thème').toContain('Searched in topic: Java')

    view.wrapper.unmount()
    const later = await page(three)
    expect((await later.ask()).filters).toEqual({ collection: 'TypeScript' })
    await choose(later, t('topics.label'), 'All topics')
    expect(await later.ask()).not.toHaveProperty('filters')
  })

  it.each([
    ['un seul thème', () => json(['Java'])], ['un thème disparu', () => json(['TypeScript', 'Go'])],
  ])('%s : le choix retenu ne limite pas la recherche en cachette', async (_name, collections) => {
    localStorage.setItem('topic', 'Java')
    const view = await page(collections)
    expect(await view.ask()).not.toHaveProperty('filters')
  })

  it('sans choix possible, le menu n\'apparaît pas', async () => {
    expect(hasMenu(await page(() => json(['Java'])))).toBe(false)
  })

  it('une panne laisse poser la question, sans thème, et une trace dans la console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    localStorage.setItem('topic', 'Java')
    const view = await page(() => json({}, 500))
    expect(hasMenu(view)).toBe(false)
    expect(await view.ask()).not.toHaveProperty('filters')
    expect(view.text()).toContain('Oui')
    expect(warn).toHaveBeenCalledWith('Topics not loaded', expect.anything())
  })
})

describe('thème d\'un document', () => {
  const revision = {
    id: 'r1', markdown: '## Rates', lockVersion: 1,
    meta: { title: 'Rates', collection: 'uncategorized', document_type: 'd', tags: [], synonyms: [], related_references: [] },
  }
  function editor() {
    const view = render(RevisionEditor, { revision, topics: ['Java', 'TypeScript'], editable: true, pending: false })
    return { ...view, saved: () => (view.emitted('save')[0] as [{ collection: string }])[0].collection }
  }

  it('propose tous les thèmes existants, malgré le texte déjà présent', async () => {
    const view = editor()
    await choose(view, t('fields.collection'), 'Java')
    await view.button(t('review.save')).trigger('click')
    expect(view.saved()).toBe('Java')
  })

  it('accepte un nouveau thème', async () => {
    const view = editor()
    await view.field(t('fields.collection')).setValue(' Rust ')
    await view.button(t('review.save')).trigger('click')
    expect(view.saved()).toBe('Rust')
  })

  it('la page ne charge les thèmes qu\'une fois, même après un enregistrement', async () => {
    let lockVersion = 1
    const api = mockApi({
      'GET /api/collections': () => json(['Java']),
      'GET /api/revisions/r1': () => json({ ...revision, lockVersion, title: 'Rates', status: 'draft', alerts: [], events: [], sourceText: null }),
      'PUT /api/revisions/r1': () => { lockVersion++; return noContent() },
    })
    const view = render(RevisionPage, { id: 'r1' })
    await flushPromises()
    await view.button(t('review.save')).trigger('click')
    await flushPromises()
    expect(api.names().filter((name) => name === 'GET /api/revisions/r1')).toHaveLength(2)
    expect(api.names().filter((name) => name === 'GET /api/collections')).toHaveLength(1)
    expect((await openMenu(view, t('fields.collection'))).map((o) => o.textContent!.trim())).toEqual(['Java'])
  })
})

describe('thème d\'une question de référence', () => {
  const passage = (documentId: string, collection: string): PublishedPassage => ({ key: `${documentId}#1`, documentId, collection, title: documentId, heading: '1' })
  const initial: QuestionFields = { locale: 'en', question: 'What is a type?', collection: null, expectedPassages: ['guide', 'ts#1', 'gone#1'], mustContain: [], mustNotContain: [] }
  const form = (passages: PublishedPassage[]) => render(ReferenceQuestionForm, { initial, passages, editing: true, pending: false })

  it('choisir un thème retire les passages des autres, qui ne pourraient pas être trouvés', async () => {
    const view = form([passage('guide', 'Java'), passage('ts', 'TypeScript'), passage('old', 'java')])
    await choose(view, t('topics.label'), 'TypeScript')
    await view.wrapper.get('form').trigger('submit')
    expect(view.emitted('save')).toEqual([[{ ...initial, collection: 'TypeScript', expectedPassages: ['ts#1', 'gone#1'] }]])
  })

  it('avec un seul thème, rien à choisir', () => {
    expect(form([passage('guide', 'Java'), passage('old', 'java')]).text()).not.toContain(t('topics.label'))
  })
})
