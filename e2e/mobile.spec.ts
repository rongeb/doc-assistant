import config from '../config/assistant.json' with { type: 'json' }
import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { ADMIN } from './scenarios.ts'

test('sur téléphone, rien ne déborde et tout se touche du doigt', async ({ page }) => {
  const check = async (step: string) => {
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, step).toBe(0)
    // cases, boutons radio et interrupteurs : c'est aussi leur texte que l'on touche
    const targets = page.locator('main, header').locator('button:not([role=radio], [role=checkbox], [role=switch]), nav a, input:not([type=file])')
    for (const target of await targets.filter({ visible: true }).all()) {
      const box = (await target.boundingBox())!
      const name = await target.evaluate((el) => `${el.tagName} ${el.textContent || el.getAttribute('aria-label')} ${el.id}`)
      if (box.width < 2) continue                       // champ natif caché derrière une case
      expect(Math.min(box.height, box.width), `${step} : ${name}`).toBeGreaterThanOrEqual(44)
    }
  }

  // deux catégories : le menu est affiché, quels que soient les documents des autres tests
  await page.route('**/api/collections', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: ['Java', 'TypeScript'] }) : route.fallback()))
  await page.goto('/')
  await page.getByLabel(en.categories.label, { exact: true }).click()
  await page.getByRole('option', { name: en.categories.generalAll }).click()
  await page.getByRole('button', { name: config.locales.en.suggestions[0] }).tap()
  await expect(page.getByRole('button', { name: en.feedback.yes, exact: true })).toBeVisible()
  await check('assistant')
  await page.goto('/login')
  await expect(page.getByRole('button', { name: /Google/ })).toBeVisible()
  await check('connexion')

  await signIn(page, ADMIN)
  await page.goto('/users')
  await expect(page.getByRole('list', { name: en.users.title }).getByRole('listitem').first()).toBeVisible()
  await check('comptes')
  await page.goto('/quality')
  await page.getByRole('list', { name: en.quality.history }).getByRole('button').last().tap()
  await expect(page.getByText(en.quality.problems.gone)).toBeVisible()
  await page.getByRole('button', { name: en.quality.addQuestion }).tap()
  await check('contrôle qualité')
  for (const path of ['/categories', '/documents/search', '/documents/guide', '/account']) {
    await page.goto(path)
    await check(path)
  }
  await page.goto('/categories')
  await expect(page.getByRole('main').getByRole('listitem').first()).toBeVisible()
  await check('catégories')
  await page.goto('/documents/search')
  await expect(page.getByRole('list', { name: en.search.results })).toBeVisible()
  await check('recherche')
  await page.goto('/documents?tab=published')
  await expect(page.getByRole('list', { name: en.documents.published }).getByRole('listitem').first()).toBeVisible()
  await check('documents')
  await page.locator('input[type=file]').setInputFiles(htmlFile('un-nom-de-fichier-particulierement-long-pour-un-telephone.html', '<h1>Titre</h1><p>Texte</p>'))
  await page.getByRole('button', { name: en.upload.send, exact: true }).tap()
  await page.getByRole('button', { name: en.review.submit }).tap()
  await expect(page.getByRole('button', { name: en.review.approve })).toBeVisible()
  await check('validation')
  await page.getByRole('button', { name: en.review.reject }).tap()
  await check('refus')
})
