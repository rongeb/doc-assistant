import AxeBuilder from '@axe-core/playwright'
import config from '../config/assistant.json' with { type: 'json' }
import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { ADMIN, QUESTIONS } from './scenarios.ts'

for (const colorScheme of ['light', 'dark'] as const) {
  test(`contrastes et noms accessibles, thème ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' })
    const external: string[] = []
    page.on('request', (r) => { if (!/^(http:\/\/127\.0\.0\.1|data:|blob:)/.test(r.url())) external.push(r.url()) })
    const check = async (step: string) => {
      // les transitions de couleur doivent être finies avant la mesure
      await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => {}))))
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()
      expect(violations.map((v) => `${v.id} : ${v.nodes.map((n) => n.target).join(', ')}`), step).toEqual([])
    }

    // deux catégories : le menu est affiché, quels que soient les documents des autres tests
    await page.route('**/api/collections', (route) => (route.request().method() === 'GET' ? route.fulfill({ json: ['Java', 'TypeScript'] }) : route.fallback()))
    await page.goto('/')
    await page.getByLabel(en.categories.label, { exact: true }).click()
    await page.getByRole('option', { name: en.categories.generalAll }).click()
    await expect(page.locator('html.dark')).toHaveCount(colorScheme === 'dark' ? 1 : 0)
    await page.getByRole('button', { name: config.locales.en.suggestions[0] }).click()
    await expect(page.getByText(en.feedback.question)).toBeVisible()
    await check('réponse')
    await page.getByRole('textbox').fill(QUESTIONS.failure)
    await page.getByRole('textbox').press('Enter')
    await expect(page.getByRole('alert')).toBeVisible()
    await check('erreur')

    await page.goto('/login?error=ACCOUNT_NOT_LINKED')
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(page.getByRole('button', { name: /Google/ })).toBeVisible()
    await check('connexion')

    await signIn(page, ADMIN)
    await page.goto('/users')
    await expect(page.getByRole('list', { name: en.users.title }).getByRole('listitem').first()).toBeVisible()
    await check('comptes')
    await page.goto('/quality')
    await page.getByRole('list', { name: en.quality.history }).getByRole('button').last().click()
    await expect(page.getByText(en.quality.problems.gone)).toBeVisible()
    await page.getByText(en.quality.guide.title).click()
    await page.getByRole('button', { name: en.quality.addQuestion }).click()
    await check('contrôle qualité')
    await page.goto('/categories')
    await page.getByLabel(en.categories.new).fill(`Contraste ${colorScheme}`)
    await page.getByRole('button', { name: en.categories.add, exact: true }).click()
    await page.getByRole('button', { name: en.review.delete }).first().click()
    await expect(page.getByRole('dialog')).toBeVisible()
    await check('suppression d\'une catégorie')
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toBeHidden()
    await check('catégories')
    await page.goto('/documents/search')
    await expect(page.getByRole('list', { name: en.search.results })).toBeVisible()
    await check('recherche')
    await page.goto('/documents/guide')
    await check('conseils')
    await page.goto('/account')
    await check('compte')
    await page.goto('/documents?tab=published')
    await expect(page.getByRole('list', { name: en.documents.published }).getByRole('listitem').first()).toBeVisible()
    await page.locator('input[type=file]').setInputFiles(htmlFile(`contraste-${colorScheme}.html`, '<p><a href="https://x.test">Lien</a> <code>code</code></p><table><tr><th>A</th></tr><tr><td>1</td></tr></table>'))
    await check('documents')
    await page.getByRole('button', { name: en.upload.send, exact: true }).click()
    await expect(page.getByText(en.alerts.noHeading)).toBeVisible()
    await check('brouillon')
    await page.getByRole('button', { name: en.review.submit }).click()
    await expect(page.getByRole('button', { name: en.review.approve })).toBeVisible()
    await check('validation')
    await page.getByRole('button', { name: en.review.reject }).click()
    await check('refus')
    expect(external, 'aucune ressource externe, icônes comprises').toEqual([])
  })
}
