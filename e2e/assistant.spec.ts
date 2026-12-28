import type { Page } from '@playwright/test'
import config from '../config/assistant.json' with { type: 'json' }
import messages from '../web/src/locales/en.json' with { type: 'json' }
import { expect, test } from './base.ts'
import { QUESTIONS } from './scenarios.ts'

const assistant = config.locales.en

const field = (page: Page) => page.getByRole('textbox', { name: messages.assistant.question })
const sendButton = (page: Page) => page.getByRole('button', { name: messages.assistant.send, exact: true })
const sources = (page: Page) => page.getByRole('list', { name: messages.assistant.sources })
const rating = (page: Page) => page.getByText(messages.feedback.question)
// Le texte est aussi présent dans une zone masquée destinée aux lecteurs d'écran
const answer = (page: Page, text: string) => page.getByText(text).and(page.locator(':not([aria-live])'))

async function ask(page: Page, question: string) {
  await field(page).fill(question)
  await field(page).press('Enter')
}

test.beforeEach(async ({ page }) => { await page.goto('/') })

test('présente l\'assistant tel qu\'il est configuré', async ({ page }) => {
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(assistant.name)
  await expect(page).toHaveTitle(assistant.name)
  for (const s of assistant.suggestions) await expect(page.getByRole('button', { name: s })).toBeVisible()
  await expect(page.getByRole('link', { name: assistant.contact.label })).toHaveAttribute('href', assistant.contact.url)
})

test('un clic sur une suggestion pose la question ; la réponse cite sa source et se note', async ({ page }) => {
  await page.getByRole('button', { name: assistant.suggestions[0] }).click()

  await expect(field(page)).toHaveValue(assistant.suggestions[0]!)
  await expect(answer(page, 'You can keep a book for 21 days [E1].')).toBeVisible()
  await expect(sources(page).getByRole('listitem')).toHaveCount(1)          // seules les sources citées
  await expect(sources(page)).toContainText('Règlement de la médiathèque')

  const saved = page.waitForResponse('**/api/feedback')
  await page.getByRole('button', { name: messages.feedback.yes, exact: true }).click()
  expect((await saved).status()).toBe(204)
  await expect(page.getByText(messages.feedback.thanks)).toBeVisible()
})

test('une question trop courte ne part pas', async ({ page }) => {
  await expect(sendButton(page)).toBeDisabled()
  await field(page).fill('  a  ')
  await expect(sendButton(page)).toBeDisabled()
  await field(page).fill('How long?')
  await expect(sendButton(page)).toBeEnabled()
})

test('la réponse s\'affiche au fil de l\'eau', async ({ page }) => {
  await ask(page, QUESTIONS.slow)

  await expect(answer(page, '21 days')).toBeVisible()
  await expect(answer(page, assistant.disclaimer)).toBeHidden()
  await expect(sendButton(page)).toBeDisabled()
  await expect(rating(page)).toBeHidden()

  await expect(answer(page, assistant.disclaimer)).toBeVisible()
  await expect(sendButton(page)).toBeEnabled()
  await expect(rating(page)).toBeVisible()
})

test('une réponse à la source inventée est remplacée', async ({ page }) => {
  await ask(page, QUESTIONS.inventedSource)
  await expect(answer(page, assistant.messages.cautious)).toBeVisible()
  await expect(page.getByText('A doubtful claim')).toHaveCount(0)
  await expect(sources(page)).toHaveCount(0)
})

test('une question hors périmètre est reconnue', async ({ page }) => {
  await ask(page, QUESTIONS.outOfScope)
  await expect(answer(page, assistant.messages.outOfScope)).toBeVisible()
  await expect(sources(page)).toHaveCount(0)
})

test('après une panne du modèle, on peut reposer une question', async ({ page }) => {
  await ask(page, QUESTIONS.failure)
  await expect(page.getByRole('alert')).toContainText(messages.errors.ANSWER_FAILED)

  await ask(page, 'How long can I keep a book?')
  await expect(answer(page, '21 days')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('un serveur injoignable est signalé', async ({ page }) => {
  await page.route('**/api/questions', (route) => route.abort())
  await ask(page, 'How long can I keep a book?')
  await expect(page.getByRole('alert')).toContainText(messages.errors.NETWORK)
})

test('au-delà de 20 questions par minute, l\'attente est expliquée', async ({ page }) => {
  await Promise.all(Array.from({ length: 20 }, () => page.request.post('/api/questions', { data: { question: 'A book?' } })))
  await ask(page, 'One question too many?')
  await expect(page.getByRole('alert')).toContainText(messages.errors.TOO_MANY_REQUESTS)
})

test('le HTML renvoyé par le modèle est affiché, jamais exécuté', async ({ page }) => {
  await ask(page, QUESTIONS.html)
  await expect(answer(page, '<img src=x')).toBeVisible()
  await expect(page.locator('main img')).toHaveCount(0)
  await expect(page).toHaveTitle(assistant.name)
})

test('une adresse inconnue ramène à l\'assistant', async ({ page }) => {
  await page.goto('/some/unknown/page')
  await expect(page).toHaveURL('/')
  await expect(field(page)).toBeVisible()
})
