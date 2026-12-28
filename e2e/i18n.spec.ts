import type { Page } from '@playwright/test'
import config from '../config/assistant.json' with { type: 'json' }
import en from '../web/src/locales/en.json' with { type: 'json' }
import fr from '../web/src/locales/fr.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { CONTRIBUTOR } from './scenarios.ts'

const title = (page: Page) => page.getByRole('heading', { level: 1 })
const choose = (page: Page, name: 'English' | 'Français') => page.getByRole('button', { name }).click()

test('l\'affichage démarre en anglais, même dans un navigateur en français', async ({ page }) => {
  await page.goto('/')
  expect(await page.evaluate(() => navigator.language)).toBe('fr-FR')
  await expect(title(page)).toHaveText(config.locales.en.name)
  await expect(page.getByRole('textbox', { name: en.assistant.question })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
})

test('le français s\'applique à toute la page, à la réponse, et reste choisi', async ({ page }) => {
  await page.goto('/')
  await choose(page, 'Français')
  await expect(title(page)).toHaveText(config.locales.fr.name)
  await expect(page).toHaveTitle(config.locales.fr.name)
  await expect(page.locator('html')).toHaveAttribute('lang', 'fr')

  await page.getByRole('button', { name: config.locales.fr.suggestions[0] }).click()
  await expect(page.locator('main p.whitespace-pre-wrap')).toContainText('Un livre se garde 21 jours [E1].')
  await expect(page.getByText(fr.feedback.question)).toBeVisible()

  await page.reload()
  await expect(title(page)).toHaveText(config.locales.fr.name)
  await page.goto('/login')
  await expect(title(page)).toHaveText(fr.login.title)

  await choose(page, 'English')
  await expect(title(page)).toHaveText(en.login.title)
})

test('une erreur et des alertes déjà affichées changent aussi de langue', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/documents')
  const input = page.locator('input[type=file]')
  await input.setInputFiles(htmlFile('vide.html', ''))
  await page.getByRole('button', { name: en.upload.send, exact: true }).click()
  await expect(page.getByRole('alert')).toContainText(en.errors.EMPTY_FILE)
  await choose(page, 'Français')
  await expect(page.getByRole('alert')).toContainText(fr.errors.EMPTY_FILE)

  await input.setInputFiles(htmlFile('long.html', `<p>${'mot '.repeat(1000)}</p>`))
  await page.getByRole('button', { name: fr.upload.send, exact: true }).click()
  await expect(page.getByText('2 points à vérifier')).toBeVisible()
  await expect(page.getByText(/^Bloc trop long \(3999 caractères\) : mot/)).toBeVisible()
  await choose(page, 'English')
  await expect(page.getByText('2 points to check')).toBeVisible()
  await expect(page.getByText(/^Block too long \(3999 characters\): mot/)).toBeVisible()
})
