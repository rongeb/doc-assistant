import type { Page } from '@playwright/test'
import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, signIn, test } from './base.ts'
import { ADMIN, CONTRIBUTOR, FRONT, PASSWORD } from './scenarios.ts'

const signOut = (page: Page) => page.getByRole('button', { name: en.nav.signOut }).click()
const password = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true })

async function fillLogin(page: Page, email: string, value: string) {
  await page.getByRole('textbox', { name: en.login.email }).fill(email)
  await page.getByLabel(en.login.password, { exact: true }).fill(value)
  await page.getByRole('main').getByRole('button', { name: en.login.submit }).click()
}

/** L'administrateur crée un compte et recopie le lien d'activation. */
async function invite(page: Page, email: string): Promise<string> {
  await signIn(page, ADMIN)
  await page.goto('/users')
  await page.getByLabel(en.users.name).fill('Invited')
  await page.getByLabel(en.login.email).fill(email)
  await page.getByRole('button', { name: en.users.invite }).click()
  const link = await page.getByText(`${FRONT}/activate#`).textContent()
  await signOut(page)
  await expect(page.getByRole('link', { name: en.nav.signIn })).toBeVisible()
  return link!
}

test('connexion, erreur, puis déconnexion', async ({ page }) => {
  await page.goto('/documents')
  await expect(page).toHaveURL('/login?redirect=/documents')
  await fillLogin(page, CONTRIBUTOR, 'wrong')
  await expect(page.getByRole('alert')).toContainText(en.errors.INVALID_CREDENTIALS)
  await fillLogin(page, CONTRIBUTOR, PASSWORD)
  await expect(page).toHaveURL('/documents')
  await expect(page.getByRole('link', { name: en.nav.users })).toHaveCount(0)
  await page.goto('/users')
  await expect(page).toHaveURL('/documents')
  expect(await page.evaluate(() => document.cookie), 'session invisible des scripts').toBe('')

  await signOut(page)
  await expect(page).toHaveURL('/')
  await page.goto('/documents')
  await expect(page).toHaveURL('/login?redirect=/documents')
})

test('une invitation permet de choisir son mot de passe', async ({ page }) => {
  const link = await invite(page, 'invited@example.test')
  await page.goto(link)
  await expect(page.getByLabel(en.login.email)).toHaveValue('invited@example.test')
  await expect(page).toHaveURL('/activate')               // le jeton a quitté la barre d'adresse
  await page.getByLabel(en.password.new).fill('short')
  await page.getByRole('button', { name: en.password.save }).click()
  await expect(page.getByRole('alert')).toContainText(en.errors.PASSWORD_TOO_SHORT)

  await page.getByRole('button', { name: en.password.show }).click()
  await expect(password(page, en.password.new)).toHaveValue('short')
  await page.getByLabel(en.password.new).fill('my own long sentence')
  await page.getByRole('button', { name: en.password.save }).click()
  await expect(page.getByText(en.login.ready)).toBeVisible()
  await fillLogin(page, 'invited@example.test', 'my own long sentence')
  await expect(page).toHaveURL('/documents')

  await page.goto('/')
  await page.goto(link)
  await expect(page.getByRole('alert')).toContainText(en.errors.INVALID_LINK)
})

test('une invitation permet aussi de relier son compte Google', async ({ page }) => {
  await page.goto('/login')
  const google = page.getByRole('button', { name: /Google/ })
  await google.click()
  await expect(page.getByRole('alert')).toContainText(en.errors.ACCOUNT_NOT_LINKED)

  await page.goto(await invite(page, 'google@example.test'))
  await google.click()
  await expect(page).toHaveURL('/documents')
  await signOut(page)
  await expect(page).toHaveURL('/')
  await page.goto('/login')
  await google.click()
  await expect(page).toHaveURL('/documents')
  await page.goto('/account')
  await expect(page.getByText('google@example.test')).toBeVisible()
})

test('un compte désactivé est renvoyé à la connexion', async ({ page, browser }) => {
  await page.goto(await invite(page, 'leaver@example.test'))
  await page.getByLabel(en.password.new).fill(PASSWORD)
  await page.getByRole('button', { name: en.password.save }).click()
  await fillLogin(page, 'leaver@example.test', PASSWORD)
  await expect(page).toHaveURL('/documents')

  const admin = await (await browser.newContext({ baseURL: FRONT })).newPage()
  await signIn(admin, ADMIN)
  await admin.goto('/users')
  await admin.getByRole('listitem').filter({ hasText: 'leaver@example.test' }).getByRole('button', { name: en.users.disable }).click()
  await expect(admin.getByRole('listitem').filter({ hasText: 'leaver@example.test' })).toContainText(en.users.disabled)
  await admin.context().close()

  await page.reload()
  await expect(page).toHaveURL('/login?redirect=/documents')
})

test('après connexion, on revient à la page demandée, jamais vers un autre site', async ({ page }) => {
  await page.goto('/account')
  await expect(page).toHaveURL('/login?redirect=/account')
  await fillLogin(page, CONTRIBUTOR, PASSWORD)
  await expect(page).toHaveURL('/account')
  await signOut(page)
  await expect(page).toHaveURL('/')
  for (const redirect of ['https://evil.test/', '//evil.test/documents']) {
    await page.goto(`/login?redirect=${encodeURIComponent(redirect)}`)
    await fillLogin(page, CONTRIBUTOR, PASSWORD)
    await expect(page).toHaveURL('/documents')
    await signOut(page)
    await expect(page).toHaveURL('/')
  }
})

test('un second lien ouvert dans le même onglet remplace le premier', async ({ page }) => {
  const link = await invite(page, 'second-link@example.test')
  await page.goto(`/activate#${'x'.repeat(43)}`)
  await expect(page.getByRole('alert')).toContainText(en.errors.INVALID_LINK)
  await page.goto(link)
  await expect(page.getByLabel(en.login.email)).toHaveValue('second-link@example.test')
})

test('une déconnexion manquée est signalée', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/account')
  await page.route('**/api/auth/logout', (route) => route.abort())
  await signOut(page)
  await expect(page.getByRole('alert')).toContainText(en.errors.NETWORK)
  await expect(page.getByRole('button', { name: en.nav.signOut })).toBeVisible()
})

test('sans connexion externe activée, seuls l’e-mail et le mot de passe sont proposés', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.fulfill({ json: { user: null, providers: [], passwordReset: false } }))
  await page.goto('/login')
  await expect(page.locator('form')).toBeVisible()
  await expect(page.locator('main form button[type=submit]')).toBeVisible()
  await expect(page.getByRole('button', { name: /Google|Microsoft/ })).toHaveCount(0)
})
