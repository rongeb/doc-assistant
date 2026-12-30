import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import AccountForm from '../src/components/AccountForm.vue'
import AccountList from '../src/components/AccountList.vue'
import AlertList from '../src/components/AlertList.vue'
import AnswerCard from '../src/components/AnswerCard.vue'
import AnswerFeedback from '../src/components/AnswerFeedback.vue'
import ErrorAlert from '../src/components/ErrorAlert.vue'
import InvitationNotice from '../src/components/InvitationNotice.vue'
import LanguageSwitcher from '../src/components/LanguageSwitcher.vue'
import MarkdownView from '../src/components/MarkdownView.vue'
import PageImportForm from '../src/components/PageImportForm.vue'
import PasswordField from '../src/components/PasswordField.vue'
import ProviderButtons from '../src/components/ProviderButtons.vue'
import QuestionForm from '../src/components/QuestionForm.vue'
import ReviewDecision from '../src/components/ReviewDecision.vue'
import RevisionEditor from '../src/components/RevisionEditor.vue'
import RevisionHistory from '../src/components/RevisionHistory.vue'
import RevisionList from '../src/components/RevisionList.vue'
import UploadForm from '../src/components/UploadForm.vue'
import type { Account } from '../src/services/accounts.ts'
import { deferred, failure, json, mockApi, noContent, render, t } from './helpers.ts'

const disabled = (b: { attributes: (name: string) => string | undefined }) => b.attributes('disabled') !== undefined

describe('assistant', () => {
  describe('QuestionForm', () => {
    const form = (props = {}) => render(QuestionForm, { modelValue: '', pending: false, suggestions: [], ...props })

    it('n\'envoie qu\'une question d\'au moins 3 caractères, sans les espaces autour', async () => {
      const { wrapper, button, emitted } = form({ modelValue: '  ab  ' })
      expect(disabled(button(t('assistant.send')))).toBe(true)
      await wrapper.get('form').trigger('submit')
      expect(emitted('send')).toEqual([])
      await wrapper.setProps({ modelValue: '  How long?  ' })
      await wrapper.get('form').trigger('submit')
      expect(emitted('send')).toEqual([['How long?']])
    })

    it('la touche Entrée n\'envoie rien pendant une réponse', async () => {
      const { wrapper, emitted } = form({ modelValue: 'How long?', pending: true })
      await wrapper.get('form').trigger('submit')
      expect(emitted('send')).toEqual([])
    })

    it('une suggestion remplit le champ et part aussitôt', async () => {
      const { button, emitted } = form({ suggestions: ['How long can I keep a book?'] })
      await button('How long can I keep a book?').trigger('click')
      expect(emitted('update:modelValue')).toEqual([['How long can I keep a book?']])
      expect(emitted('send')).toEqual([['How long can I keep a book?']])
    })
  })

  describe('AnswerCard', () => {
    const sources = [
      { id: 'E1', title: '2.1 Loan period', document: 'Library rules', url: 'https://example.test/rules' },
      { id: 'E10', title: '3 Computers', document: 'Library rules', url: null },
    ]

    it('ne montre que les sources citées, sans confondre E1 et E10', () => {
      const { text, wrapper } = render(AnswerCard, { answer: 'On request [ref: E10 ].', sources })
      expect(text()).toContain('On request [E10].')
      expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['[E10] 3 Computers — Library rules'])
      expect(wrapper.find('li a').exists()).toBe(false)
    })

    it('ouvre la source dans un nouvel onglet quand elle a une adresse', () => {
      const { wrapper } = render(AnswerCard, { answer: '21 days [ref:E1]', sources })
      expect(wrapper.get('li a').attributes()).toMatchObject({ href: 'https://example.test/rules', target: '_blank' })
    })

    it('affiche comme du texte le HTML que le modèle écrirait', () => {
      const { wrapper, text } = render(AnswerCard, { answer: '<img src=x onerror=alert(1)>', sources: [] })
      expect(wrapper.find('img').exists()).toBe(false)
      expect(text()).toContain('<img src=x onerror=alert(1)>')
    })
  })

  describe('AnswerFeedback', () => {
    it.each([['yes', 1], ['no', -1]] as const)('« %s » envoie %i, puis remercie', async (name, value) => {
      const api = mockApi({ 'POST /api/feedback': noContent })
      const { button, text } = render(AnswerFeedback, { exchangeId: 'x1' })
      await button(t(`feedback.${name}`)).trigger('click')
      await flushPromises()
      expect(api.calls[0]!.body).toEqual({ exchangeId: 'x1', value })
      expect(text()).toBe(t('feedback.thanks'))
    })

    it('bloque un second vote pendant l\'envoi, et laisse réessayer après un échec', async () => {
      const reply = deferred<Response>()
      mockApi({ 'POST /api/feedback': () => reply.promise })
      const { button, text } = render(AnswerFeedback, { exchangeId: 'x1' })
      await button(t('feedback.yes')).trigger('click')
      expect(disabled(button(t('feedback.no')))).toBe(true)
      reply.resolve(failure('ERROR', 500))
      await flushPromises()
      expect(text()).toContain(t('feedback.failed'))
      expect(disabled(button(t('feedback.yes')))).toBe(false)
    })
  })
})

describe('relecture des documents', () => {
  describe('ReviewDecision', () => {
    const decision = (props = {}) => render(ReviewDecision, { alertCount: 0, own: false, pending: false, ...props })

    it('sans alerte, on valide directement', async () => {
      const { wrapper, button, emitted } = decision()
      expect(wrapper.find('[role=checkbox]').exists()).toBe(false)
      await button(t('review.approve')).trigger('click')
      expect(emitted('approve')).toHaveLength(1)
    })

    it('avec des alertes, il faut d\'abord confirmer les avoir vérifiées', async () => {
      const { wrapper, button, emitted } = decision({ alertCount: 2 })
      expect(disabled(button(t('review.approve')))).toBe(true)
      await wrapper.get('[role=checkbox]').trigger('click')
      expect(disabled(button(t('review.approve')))).toBe(false)
      await button(t('review.approve')).trigger('click')
      expect(emitted('approve')).toHaveLength(1)
    })

    it('le motif n\'apparaît que si l\'on refuse ; des espaces n\'en sont pas un', async () => {
      const { wrapper, button, field, emitted, text } = decision()
      expect(text()).not.toContain(t('review.reason'))
      await button(t('review.reject')).trigger('click')
      expect(disabled(button(t('review.confirmReject')))).toBe(true)
      await field(t('review.reason')).setValue('   ')
      expect(disabled(button(t('review.confirmReject')))).toBe(true)
      await field(t('review.reason')).setValue('  Wrong amount ')
      await wrapper.get('form').trigger('submit')
      expect(emitted('reject')).toEqual([['Wrong amount']])
    })

    it('renoncer au refus ramène les deux décisions', async () => {
      const { button, hasButton } = decision()
      await button(t('review.reject')).trigger('click')
      expect(hasButton(t('review.approve'))).toBe(false)
      await button(t('documents.cancel')).trigger('click')
      expect(hasButton(t('review.approve'))).toBe(true)
    })

    it('bloque les deux décisions pendant l\'envoi', async () => {
      const { button } = decision({ pending: true })
      expect(disabled(button(t('review.approve')))).toBe(true)
      expect(disabled(button(t('review.reject')))).toBe(true)
    })

    it('prévient quand on relit son propre dépôt', () => {
      expect(decision({ own: true }).text()).toContain(t('review.own'))
      expect(decision().text()).not.toContain(t('review.own'))
    })
  })

  describe('RevisionEditor', () => {
    const revision = {
      id: 'r1', markdown: '## Rates', lockVersion: 1,
      meta: { title: 'Rates', collection: 'c', document_type: 'd', tags: ['room', 'price'], synonyms: [], related_references: [], doc_version: null },
    }
    const editor = (props = {}) => {
      const view = render(RevisionEditor, { revision: { ...revision, sourceText: null }, categories: [], editable: true, publishes: false, pending: false, ...props })
      return { ...view, markdown: () => view.wrapper.get(`textarea[aria-label="${t('review.converted')}"]`) }
    }

    it('nettoie les listes et n\'envoie pas les champs vides', async () => {
      const { field, button, emitted, markdown: converted } = editor()
      expect((field(t('fields.tags')).element as HTMLInputElement).value).toBe('room, price')
      await field(t('fields.title')).setValue(' Rates 2026 ')
      await field(t('fields.tags')).setValue('room, , hall ,')
      await field(t('fields.doc_version')).setValue('  ')
      await field(t('fields.effective_date')).setValue('2026-01-01')
      await converted().setValue('## New rates')
      await button(t('review.save')).trigger('click')
      const [meta, markdown] = emitted('save')[0] as [Record<string, unknown>, string]
      expect(markdown).toBe('## New rates')
      expect(meta).toMatchObject({ title: 'Rates 2026', tags: ['room', 'hall'], synonyms: [], effective_date: '2026-01-01' })
      expect(meta.doc_version).toBeUndefined()
      expect(meta.public_url).toBeUndefined()
    })

    it('un texte trop long ne s\'envoie pas, et le message dit de combien', async () => {
      const { wrapper, button, markdown, emitted } = editor({ revision: { ...revision, sourceText: null, markdown: 'a'.repeat(500_001) } })
      expect(wrapper.get('[role=alert]').text()).toContain('500,001 characters: 500,000 at most')
      expect([t('review.submit'), t('review.save')].map((name) => disabled(button(name)))).toEqual([true, true])
      await wrapper.get('form').trigger('submit')
      expect(emitted('submit')).toEqual([])
      expect(disabled(button(t('review.delete')))).toBe(false)
      await markdown().setValue('a'.repeat(500_000))
      expect(wrapper.find('[role=alert]').exists()).toBe(false)
      expect(disabled(button(t('review.submit')))).toBe(false)
    })

    it('soumettre envoie ce qui est à l\'écran, sans toucher à la version d\'origine', async () => {
      const { wrapper, markdown, emitted } = editor()
      await markdown().setValue('## Changed')
      await wrapper.get('form').trigger('submit')
      expect(emitted('submit')[0]![1]).toBe('## Changed')
      expect(emitted('save')).toEqual([])
      expect(revision.markdown).toBe('## Rates')
    })

    it('une version figée se lit sans pouvoir être modifiée', async () => {
      const { field, button, hasButton, markdown } = editor({ editable: false })
      expect(field(t('fields.title')).attributes('readonly')).toBeDefined()
      expect(field(t('categories.label')).attributes('readonly')).toBeDefined()
      await button(t('review.views.raw')).trigger('click')
      expect(markdown().attributes('readonly')).toBeDefined()
      for (const name of ['submit', 'save', 'delete'] as const) expect(hasButton(t(`review.${name}`)), name).toBe(false)
    })

    it('le type de document est facultatif', async () => {
      const { field, button, emitted } = editor({ revision: { ...revision, sourceText: null, meta: { ...revision.meta, document_type: 'uncategorized' } } })
      expect((field(t('fields.document_type')).element as HTMLInputElement).value).toBe('')
      await button(t('review.save')).trigger('click')
      expect(emitted('save')[0]![0]).toMatchObject({ document_type: 'uncategorized' })
    })

    it('un champ replié qui bloque l\'envoi se déplie', async () => {
      const { wrapper, field } = editor()
      expect(wrapper.get('details').attributes('open')).toBeUndefined()
      await field(t('fields.public_url')).trigger('invalid')
      expect(wrapper.get('details').attributes('open')).toBeDefined()
    })

    it('affiche le rendu à la demande, avec ce qui vient d\'être corrigé', async () => {
      const { wrapper, button, markdown } = editor()
      await markdown().setValue('## Corrected')
      await button(t('review.views.rendered')).trigger('click')
      expect(button(t('review.views.rendered')).attributes('aria-pressed')).toBe('true')
      expect(wrapper.get('[role=region] h4').text()).toBe('Corrected')
      await button(t('review.views.raw')).trigger('click')
      expect((markdown().element as HTMLTextAreaElement).value).toBe('## Corrected')
    })

    it('annonce quand soumettre publiera aussitôt', () => {
      expect(editor({ publishes: true }).hasButton(t('review.submitAndPublish'))).toBe(true)
    })
  })

  describe('MarkdownView', () => {
    const view = (markdown: string) => render(MarkdownView, { markdown }).wrapper

    it('met en forme titres, listes, tableaux et code', () => {
      const wrapper = view('# Rates\n\n- one\n- **two**\n\n| A | B |\n|---|--:|\n| 1 | `2` |\n\n> note\n\n    code')
      expect(wrapper.get('h3').text(), 'sous les titres de la page').toBe('Rates')
      expect(wrapper.findAll('li').map((li) => li.text())).toEqual(['one', 'two'])
      expect(wrapper.get('li strong').text()).toBe('two')
      expect(wrapper.findAll('th, td').map((c) => c.text())).toEqual(['A', 'B', '1', '2'])
      expect(wrapper.findAll('td')[1]!.attributes('style')).toContain('right')
      expect([wrapper.get('blockquote').text(), wrapper.get('pre').text()]).toEqual(['note', 'code'])
    })

    it('n\'exécute rien de ce que contient le document', () => {
      const wrapper = view('<img src=x onerror=alert(1)> <script>alert(1)</script>\n\n<iframe src="https://x.test"></iframe>\n\n![photo](https://x.test/pixel.png)')
      expect(wrapper.find('img, script, iframe').exists()).toBe(false)
      expect(wrapper.text()).toContain('<img src=x onerror=alert(1)>')
      expect(wrapper.text()).toContain('[photo]')
    })

    it('seuls les liens web et e-mail s\'ouvrent, dans un nouvel onglet', () => {
      const wrapper = view('[a](https://x.test) [b](javascript:alert(1)) [c](//evil.test) [d](/users) [e](data:text/html,x) [f](mailto:a@x.test)')
      expect(wrapper.findAll('a').map((a) => a.attributes('href'))).toEqual(['https://x.test', 'mailto:a@x.test'])
      expect(wrapper.get('a').attributes()).toMatchObject({ target: '_blank', rel: 'noopener noreferrer nofollow' })
      expect(wrapper.text()).toContain('c')
    })
  })

  it('AlertList traduit chaque alerte avec ses valeurs', () => {
    const { text } = render(AlertList, {
      alerts: [
        { code: 'quantityMismatch', params: { quantity: '50 €', source: 1, markdown: 0 } },
        { code: 'noHeading', params: {} },
      ],
    })
    expect(text()).toContain('50 €')
    expect(text()).toContain(t('alerts.noHeading'))
    expect(render(AlertList, { alerts: [] }).text()).toContain(t('review.noAlert'))
  })

  it('RevisionHistory signale une validation par l\'auteur lui-même', () => {
    const event = { at: '2026-03-05T12:00:00Z', action: 'revision_approved', userName: 'Camille', own: false, automatic: false }
    expect(render(RevisionHistory, { events: [event] }).text()).not.toContain(t('review.selfApproved'))
    const own = render(RevisionHistory, { events: [{ ...event, own: true }] }).text()
    expect(own).toContain(`${t('events.revision_approved')}, Camille`)
    expect(own).toContain(t('review.selfApproved'))
    expect(render(RevisionHistory, { events: [{ ...event, automatic: true }] }).text()).toContain(t('events.automatic_approval'))
  })

  it('RevisionList mène à chaque version et montre son état', () => {
    const revision = { id: 'r1', title: 'Rates', status: 'submitted', alertCount: 2, authorName: 'Camille', updatedAt: '2026-03-05T12:00:00Z' }
    const { wrapper, text } = render(RevisionList, { label: 'To review', revisions: [revision] })
    expect(wrapper.get('a').attributes('href')).toBe('/documents/r1')
    expect(text()).toContain(t('status.submitted'))
    expect(text()).toContain(t('review.alerts', 2))
    expect(render(RevisionList, { label: 'To review', revisions: [] }).text()).toContain(t('documents.none'))
  })
})

describe('documents', () => {
  it('UploadForm n\'envoie qu\'une fois un fichier choisi', async () => {
    const { wrapper, button, emitted, text } = render(UploadForm, { pending: false })
    expect(text()).toContain(t('upload.tips.subject'))
    expect(text()).toContain(t('upload.tips.scan'))
    expect(disabled(button(t('upload.send')))).toBe(true)
    await wrapper.get('form').trigger('submit')
    expect(emitted('upload')).toEqual([])

    const file = new File(['x'], 'rates.docx')
    const input = wrapper.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()
    expect(disabled(button(t('upload.send')))).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect((emitted('upload')[0]![0] as File).name).toBe('rates.docx')
  })

  it('UploadForm annonce les limites et bloque un fichier trop lourd avant l\'envoi', async () => {
    const { wrapper, button, emitted, text } = render(UploadForm, { pending: false })
    expect(text()).toContain(t('upload.length', { max: '500,000' }))
    const file = new File(['x'], 'manual.pdf')
    Object.defineProperty(file, 'size', { value: 20 * 1024 * 1024 + 1 })
    const input = wrapper.get('input[type=file]')
    Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
    await input.trigger('change')
    await flushPromises()
    expect(wrapper.get('[role=alert]').text()).toBe(t('errors.FILE_TOO_LARGE'))
    expect(disabled(button(t('upload.send')))).toBe(true)
    await wrapper.get('form').trigger('submit')
    expect(emitted('upload')).toEqual([])
  })

  it('PageImportForm envoie l\'adresse sans les espaces', async () => {
    const { wrapper, button, field, emitted } = render(PageImportForm, { pending: false })
    expect(disabled(button(t('pageImport.send')))).toBe(true)
    await field(t('pageImport.url')).setValue(' https://example.test/hours ')
    expect(disabled(button(t('pageImport.send')))).toBe(false)
    await wrapper.get('form').trigger('submit')
    expect(emitted('import')).toEqual([['https://example.test/hours']])
  })
})

describe('comptes', () => {
  const account: Account = {
    id: 'u2', email: 'b@x.test', name: 'Billie', role: 'contributor', disabled: false, hasPassword: true, providers: ['google'], lastLoginAt: null,
  }

  describe('AccountList', () => {
    const list = (change: Partial<Account> = {}, props = {}) =>
      render(AccountList, { accounts: [{ ...account, ...change }], ownId: 'u1', pending: false, ...props })

    it('on ne peut pas agir sur son propre compte', () => {
      const { wrapper, text } = list({ id: 'u1' })
      expect(text()).toContain('Billie')
      expect(wrapper.findAll('button')).toHaveLength(0)
    })

    it.each([['contributor', 'users.makeAdmin', 'admin'], ['admin', 'users.makeContributor', 'contributor']] as const)(
      'propose l\'autre rôle à un compte « %s »', async (role, label, next) => {
        const { button, emitted } = list({ role })
        await button(t(label)).trigger('click')
        expect(emitted('update')).toEqual([[{ ...account, role }, { role: next }]])
      })

    it('un compte désactivé peut seulement être réactivé', async () => {
      const { wrapper, button, text, emitted } = list({ disabled: true })
      expect(text()).toContain(t('users.disabled'))
      expect(wrapper.findAll('button')).toHaveLength(1)
      await button(t('users.enable')).trigger('click')
      expect(emitted('update')[0]![1]).toEqual({ disabled: false })
    })

    it('indique comment la personne se connecte, ou qu\'elle n\'a pas encore ouvert son invitation', () => {
      expect(list().text()).toContain(`${t('login.password')}, Google`)
      expect(list({ hasPassword: false, providers: [] }).text()).toContain(t('users.pending'))
    })

    it('se fige pendant une action', () => {
      expect(list({}, { pending: true }).wrapper.findAll('button').every(disabled)).toBe(true)
    })
  })

  it('AccountForm crée un contributeur, sauf choix contraire', async () => {
    const { wrapper, field, emitted } = render(AccountForm, { pending: false })
    await field(t('users.name')).setValue('Billie')
    await field(t('login.email')).setValue('b@x.test')
    await wrapper.get('form').trigger('submit')
    expect(emitted('create')[0]).toEqual([{ email: 'b@x.test', name: 'Billie', role: 'contributor' }])
    await field(t('roles.admin')).trigger('click')
    await wrapper.get('form').trigger('submit')
    expect(emitted('create')[1]).toEqual([{ email: 'b@x.test', name: 'Billie', role: 'admin' }])
  })

  describe('InvitationNotice', () => {
    const link = 'https://docs.test/activate#token'

    it('copie le lien à transmettre', async () => {
      const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
      const { button, text } = render(InvitationNotice, { email: 'b@x.test', link })
      expect(text()).toContain(link)
      await button(t('users.copy')).trigger('click')
      expect(writeText).toHaveBeenCalledWith(link)
    })

    it('si le presse-papiers est refusé, sélectionne le lien', async () => {
      vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
      const { button } = render(InvitationNotice, { email: 'b@x.test', link })
      await button(t('users.copy')).trigger('click')
      await flushPromises()
      expect(getSelection()!.toString()).toBe(link)
    })

    it('n\'affiche pas de lien quand il est parti par e-mail', () => {
      const { text, hasButton } = render(InvitationNotice, { email: 'b@x.test', link: null })
      expect(text()).toContain(t('users.linkSent', { email: 'b@x.test' }))
      expect(hasButton(t('users.copy'))).toBe(false)
    })
  })

  it('PasswordField masque la saisie, et la montre à la demande', async () => {
    const { button, field, emitted } = render(PasswordField, { modelValue: '', label: 'Password', autocomplete: 'new-password' })
    expect(field('Password').attributes()).toMatchObject({ type: 'password', autocomplete: 'new-password' })
    await button(t('password.show')).trigger('click')
    expect(field('Password').attributes('type')).toBe('text')
    expect(button(t('password.hide')).attributes('aria-pressed')).toBe('true')
    await field('Password').setValue('secret')
    expect(emitted('update:modelValue').at(-1)).toEqual(['secret'])
  })

  describe('ProviderButtons', () => {
    const google = t('login.with', { provider: 'Google' })

    it('n\'affiche que les fournisseurs activés', () => {
      const { hasButton } = render(ProviderButtons, { providers: ['google'] })
      expect(hasButton(google)).toBe(true)
      expect(hasButton(t('login.with', { provider: 'Microsoft' }))).toBe(false)
      expect(render(ProviderButtons, { providers: [] }).wrapper.findAll('button')).toHaveLength(0)
    })

    it('part chez le fournisseur avec le jeton d\'invitation', async () => {
      const assign = vi.spyOn(location, 'assign').mockImplementation(() => {})
      const api = mockApi({ 'POST /api/auth/oidc/google': () => json({ url: 'https://accounts.example.test/' }) })
      const { button } = render(ProviderButtons, { providers: ['google'], token: 'invite' })
      await button(google).trigger('click')
      await flushPromises()
      expect(api.calls[0]!.body).toEqual({ token: 'invite' })
      expect(assign).toHaveBeenCalledWith('https://accounts.example.test/')
    })

    it('un échec s\'affiche, et l\'on peut réessayer', async () => {
      mockApi({ 'POST /api/auth/oidc/google': () => failure('INVALID_LINK', 400) })
      const { wrapper, button } = render(ProviderButtons, { providers: ['google'] })
      await button(google).trigger('click')
      await flushPromises()
      expect(wrapper.get('[role=alert]').text()).toBe(t('errors.INVALID_LINK'))
      expect(disabled(button(google))).toBe(false)
    })
  })
})

describe('en-tête et langue', () => {
  it('LanguageSwitcher change la langue, l\'annonce et la retient', async () => {
    const { button } = render(LanguageSwitcher)
    expect(button('English').attributes('aria-pressed')).toBe('true')
    await button('Français').trigger('click')
    expect(button('Français').attributes('aria-pressed')).toBe('true')
    expect(document.documentElement.lang).toBe('fr')
    expect(localStorage.getItem('locale')).toBe('fr')
  })

  it('ErrorAlert est annoncée aux lecteurs d\'écran', () => {
    expect(render(ErrorAlert, { code: 'EMAIL_TAKEN' }).wrapper.get('[role=alert]').text()).toBe(t('errors.EMAIL_TAKEN'))
  })

  describe('AppHeader', () => {
    beforeEach(() => { vi.resetModules() })          // la session est partagée : chaque test repart de zéro

    async function header(role: string | null, routes: Parameters<typeof mockApi>[0] = {}) {
      const user = role && { id: 'u1', email: 'a@x.test', name: 'A', role }
      mockApi({ 'GET /api/auth/session': () => json({ user, providers: [], passwordReset: false }), ...routes })
      const { default: AppHeader } = await import('../src/components/AppHeader.vue')
      const { render: renderFresh } = await import('./helpers.ts')
      const view = renderFresh(AppHeader)
      await flushPromises()
      return view
    }

    it.each([
      [null, ['nav.signIn'], ['nav.documents', 'nav.users', 'nav.signOut']],
      ['contributor', ['nav.documents', 'nav.account', 'nav.signOut'], ['nav.users', 'nav.categories', 'nav.signIn']],
      ['admin', ['nav.documents', 'nav.categories', 'nav.users', 'nav.signOut'], ['nav.signIn']],
    ] as const)('menu pour %s', async (role, shown, hidden) => {
      const { hasButton } = await header(role)
      for (const key of shown) expect(hasButton(t(key)), key).toBe(true)
      for (const key of hidden) expect(hasButton(t(key)), key).toBe(false)
    })

    it('le thème se choisit, est retenu, et « System » suit de nouveau l\'appareil', async () => {
      const { wrapper } = await header(null)
      const pick = async (name: string) => {
        await wrapper.get(`[aria-label="${t('theme.label')}"]`).trigger('click')
        await flushPromises()
        const option = [...document.querySelectorAll<HTMLElement>('[role=option]')].find((o) => o.textContent!.trim() === name)!
        option.click()
        await flushPromises()
      }
      const dark = () => document.documentElement.classList.contains('dark')
      expect(dark()).toBe(false)
      await pick('Dark')
      expect(dark()).toBe(true)
      expect(localStorage.getItem('vueuse-color-scheme')).toBe('dark')
      await pick('System')
      expect(dark()).toBe(false)
    })

    it('se déconnecter ramène le menu du visiteur', async () => {
      const { button, hasButton } = await header('admin', { 'POST /api/auth/logout': noContent })
      await button(t('nav.signOut')).trigger('click')
      await flushPromises()
      expect(hasButton(t('nav.signIn'))).toBe(true)
    })

    it('une déconnexion manquée se voit, et la session reste ouverte', async () => {
      const { wrapper, button, hasButton } = await header('admin', { 'POST /api/auth/logout': () => failure('ERROR', 500) })
      await button(t('nav.signOut')).trigger('click')
      await flushPromises()
      expect(wrapper.get('[role=alert]').text()).toBe(t('errors.UNAVAILABLE'))
      expect(hasButton(t('nav.signOut'))).toBe(true)
    })
  })
})
