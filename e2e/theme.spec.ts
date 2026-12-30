import type { Page } from '@playwright/test'
import en from '../web/src/locales/en.json' with { type: 'json' }
import fr from '../web/src/locales/fr.json' with { type: 'json' }
import { expect, test } from './base.ts'

const isDark = (page: Page, dark: boolean) => expect(page.locator('html.dark')).toHaveCount(dark ? 1 : 0)
async function choose(page: Page, label: string, name: string) {
  await page.getByLabel(label, { exact: true }).click()
  await page.getByRole('option', { name, exact: true }).click()
}

test('le thème choisi l\'emporte sur l\'appareil et reste retenu', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/')
  await isDark(page, false)
  await choose(page, en.theme.label, 'Dark')
  await isDark(page, true)
  await page.reload()
  await isDark(page, true)
  await page.goto('/login')
  await isDark(page, true)

  await page.getByRole('button', { name: 'Français' }).click()
  await choose(page, fr.theme.label, 'Clair')
  await page.emulateMedia({ colorScheme: 'dark' })
  await isDark(page, false)
})

test('« System », par défaut, suit l\'appareil, même en cours de visite', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await isDark(page, true)
  await page.emulateMedia({ colorScheme: 'light' })
  await isDark(page, false)
  await choose(page, en.theme.label, 'Light')
  await page.emulateMedia({ colorScheme: 'dark' })
  await isDark(page, false)
  await choose(page, en.theme.label, 'System')
  await isDark(page, true)
})
