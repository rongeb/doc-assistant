import { readFile } from 'node:fs/promises'
import type { Page } from '@playwright/test'
import { createExcel } from '../test/helpers/files.ts'
import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, openTab, signIn, test } from './base.ts'
import { ADMIN, AUTO_ADMIN, CONTRIBUTOR, PAGE_URL } from './scenarios.ts'

type File = { name: string; mimeType: string; buffer: Buffer }
const converted = (page: Page) => page.getByRole('textbox', { name: en.review.converted })
const button = (page: Page, name: string) => page.getByRole('main').getByRole('button', { name, exact: true })
const row = (page: Page, list: string, title: string) => page.getByRole('list', { name: list, exact: true }).getByRole('listitem').filter({ hasText: title })

async function upload(page: Page, file: File) {
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles(file)
  await button(page, en.upload.send).click()
  await expect(converted(page)).toBeVisible()
}

test('dépôt, correction, refus motivé, nouvelle soumission, validation puis réponse', async ({ page, browser }) => {
  await signIn(page, CONTRIBUTOR)
  await upload(page, htmlFile('horaires.html', '<p>Ouvert 6 jours sur 7.</p>'))
  await expect(page.getByText(en.alerts.noHeading)).toBeVisible()
  await expect(button(page, en.review.approve)).toHaveCount(0)
  await page.getByLabel(en.fields.title).fill('Horaires de la salle')
  await page.getByText(en.review.more).click()
  await page.getByLabel(en.fields.tags).fill('salle, horaires')
  await button(page, en.review.save).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Horaires de la salle')
  await button(page, en.review.submit).click()
  await expect(page.getByText(en.status.submitted)).toBeVisible()
  await expect(page.getByRole('region', { name: en.review.converted })).toContainText('Ouvert 6 jours sur 7.')
  await button(page, en.review.views.raw).click()
  await expect(converted(page)).not.toBeEditable()
  const url = page.url()

  const context = await browser.newContext({ baseURL: new URL(url).origin })
  const admin = await context.newPage()
  await signIn(admin, ADMIN)
  await admin.goto('/documents')
  await row(admin, en.documents.toReview, 'Horaires de la salle').getByRole('link').click()
  await expect(admin.getByRole('region', { name: en.review.source })).toContainText('Ouvert 6 jours sur 7.')
  await expect(button(admin, en.review.approve)).toBeDisabled()          // alerte pas encore vérifiée
  await button(admin, en.review.reject).click()
  await admin.getByLabel(en.review.reason).fill('Ajoutez un titre')
  await button(admin, en.review.confirmReject).click()
  await expect(admin.getByText(en.status.rejected, { exact: true }).first()).toBeVisible()

  await page.reload()
  await expect(page.getByText('Ajoutez un titre')).toBeVisible()
  await converted(page).fill('## Horaires\n\nLa salle est ouverte 6 jours sur 7.')
  await button(page, en.review.submit).click()                            // enregistre et soumet d'un geste
  await expect(page.getByText(en.review.noAlert)).toBeVisible()

  await admin.reload()
  await button(admin, en.review.approve).click()
  await expect(admin.getByText(en.status.approved, { exact: true })).toBeVisible()
  await expect(admin.getByText(new RegExp(en.events.revision_approved))).toBeVisible()
  await context.close()

  await page.goto('/')
  const answer = page.waitForResponse('**/api/questions')
  await page.getByRole('textbox').fill('La salle est ouverte quels jours, horaires ?')
  await page.getByRole('textbox').press('Enter')
  expect(await (await answer).text()).toContain('Horaires de la salle')
})

test('un fichier Excel est converti, et l\'original se télécharge', async ({ page }) => {
  const file = { name: 'Tarifs 2026.xlsx', mimeType: 'application/octet-stream', buffer: createExcel([['Service', 'Prix'], ['Salle', 3000]], '#,##0 "€"') }
  await signIn(page, CONTRIBUTOR)
  await upload(page, file)
  await expect(converted(page)).toHaveValue(/\| Salle \| 3 000 € \|/)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: /Tarifs 2026\.xlsx/ }).click()
  expect((await readFile(await (await download).path())).equals(file.buffer)).toBe(true)

  await button(page, en.review.delete).click()
  await page.getByRole('dialog').getByRole('button', { name: en.deletion.confirm }).click()
  await expect(page).toHaveURL('/documents')
})

test('un fichier Markdown garde son texte, et son titre devient celui du document', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await upload(page, { name: 'notes.md', mimeType: 'text/markdown', buffer: Buffer.from('---\nstatus: approved\n---\n\n# Prêt de jeux\n\n## Durée\n\nUn jeu se garde **7 jours**.\n') })
  await expect(converted(page)).toHaveValue('## Prêt de jeux\n\n## Durée\n\nUn jeu se garde **7 jours**.')
  await expect(page.getByLabel(en.fields.title)).toHaveValue('Prêt de jeux')
  await expect(page.getByText(en.status.draft, { exact: true })).toBeVisible()

  await button(page, en.review.delete).click()
  await page.getByRole('dialog').getByRole('button', { name: en.deletion.confirm }).click()
  await expect(page).toHaveURL('/documents')
})

test('un texte trop long est refusé au dépôt, avec sa longueur et un conseil', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/documents')
  await expect(page.getByText('500,000 characters of text maximum')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({ name: 'manuel.md', mimeType: 'text/markdown', buffer: Buffer.from(`# Manuel\n\n${'mot '.repeat(150_000)}`) })
  await button(page, en.upload.send).click()
  await expect(page.getByRole('alert')).toContainText('This document contains 600,010 characters: 500,000 at most.')
  await expect(page).toHaveURL('/documents')
})

test('un document publié se modifie, se remplace, s\'archive et se rétablit', async ({ page }) => {
  await signIn(page, ADMIN)
  await upload(page, htmlFile('girafe.html', '<h1>Girafe</h1><p>Elle mesure cinq mètres.</p>'))
  await button(page, en.review.submit).click()
  await expect(page.getByText(en.review.own)).toBeVisible()
  await button(page, en.review.approve).click()
  await expect(page.getByText(en.review.selfApproved)).toBeVisible()

  await page.goto('/documents')
  await openTab(page, en.documents.published)
  const published = row(page, en.documents.published, 'Girafe')
  await published.getByRole('button', { name: en.documents.archive }).click()
  await expect(published).toContainText(en.status.archived)
  await openTab(page, en.documents.history)
  await expect(row(page, en.documents.history, 'Girafe')).toContainText(en.status.archived)
  await openTab(page, en.documents.published)
  await published.getByRole('button', { name: en.documents.restore }).click()
  await expect(published).toContainText(en.status.approved)

  await published.getByRole('button', { name: en.documents.edit }).click()
  await expect(converted(page)).toHaveValue(/cinq mètres/)
  await expect(page.getByText(en.status.draft, { exact: true })).toBeVisible()

  await page.goto('/documents?tab=published')
  await published.getByRole('button', { name: en.documents.replace }).click()
  await page.locator('input[type=file]').setInputFiles(htmlFile('autre.html', '<h1>Autre</h1><p>Six mètres.</p>'))
  await button(page, en.upload.send).click()
  await expect(page.getByLabel(en.fields.title)).toHaveValue('Girafe')       // garde le classement du document remplacé
  await expect(converted(page)).toHaveValue(/Six mètres/)
})

test('une page web s\'importe par son lien', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/documents')
  const address = page.getByLabel(en.pageImport.url)
  await address.fill('https://example.test/missing')
  await button(page, en.pageImport.send).click()
  await expect(page.getByRole('alert')).toContainText(en.errors.PAGE_UNREACHABLE)
  await address.fill(PAGE_URL)
  await address.press('Enter')
  await expect(converted(page)).toHaveValue(/Open 6 days a week/)
  await page.getByText(en.review.more).click()
  await expect(page.getByLabel(en.fields.public_url)).toHaveValue(PAGE_URL)
  await expect(page.getByText(en.status.draft, { exact: true })).toBeVisible()
})

test('un fichier abîmé est signalé', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles({ name: 'abime.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('pas un document') })
  await button(page, en.upload.send).click()
  await expect(page.getByRole('alert')).toContainText(en.errors.UNREADABLE_FILE)
})

test('passer d\'un document à l\'autre affiche bien le second', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await upload(page, htmlFile('un.html', '<h1>Premier</h1><p>Un.</p>'))
  const first = new URL(page.url()).pathname
  await upload(page, htmlFile('deux.html', '<h1>Second</h1><p>Deux.</p>'))
  await expect(converted(page)).toHaveValue(/Deux/)
  await page.evaluate((path) => {               // changement d'adresse sans recharger, comme « Précédent »
    history.pushState({ ...history.state }, '', path)
    dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
  }, first)
  await expect(converted(page)).toHaveValue(/Un\./)
})

test('le texte d\'origine et le document converti ont la même hauteur, la décision reste à l\'écran', async ({ page }) => {
  await signIn(page, ADMIN)
  await upload(page, htmlFile('long.html', `<h2>Long</h2>${'<p>Une ligne de texte.</p>'.repeat(200)}`))
  const panels = [page.getByRole('region', { name: en.review.source }), converted(page)]
  const [source, markdown] = await Promise.all(panels.map(async (panel) => (await panel.boundingBox())!))
  expect(Math.abs(source!.y - markdown!.y)).toBeLessThan(2)
  expect(Math.abs(source!.height - markdown!.height)).toBeLessThan(2)
  await expect(button(page, en.review.submit)).toBeInViewport()
  await button(page, en.review.submit).click()
  await expect(button(page, en.review.approve)).toBeInViewport({ ratio: 1 })
  await page.getByRole('heading', { name: en.review.history }).scrollIntoViewIfNeeded()
  await expect(button(page, en.review.approve)).toBeInViewport({ ratio: 1 })
})

test('un champ replié et mal rempli se montre au moment de soumettre', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await upload(page, htmlFile('adresse.html', '<h2>Adresse</h2><p>Texte.</p>'))
  await page.getByText(en.review.more).click()
  await page.getByLabel(en.fields.public_url).fill('pas une adresse')
  await page.getByText(en.review.more).click()
  await expect(page.getByLabel(en.fields.public_url)).toBeHidden()
  await button(page, en.review.submit).click()
  await expect(page.getByLabel(en.fields.public_url)).toBeVisible()
  await expect(page.getByLabel(en.fields.public_url)).toBeFocused()
})

test('rechercher un document, puis le supprimer définitivement', async ({ page }) => {
  await signIn(page, ADMIN)
  await upload(page, htmlFile('okapi.html', '<h1>Éloge de l\'okapi</h1><h2>Vie</h2><p>Il vit en forêt.</p>'))
  await button(page, en.review.submit).click()
  await button(page, en.review.approve).click()
  await expect(page.getByText(en.quality.published)).toBeVisible()

  await page.goto('/documents')
  await page.getByRole('link', { name: en.search.title }).click()
  await page.getByLabel(en.search.query).fill('eloge OKAPI')
  const result = row(page, en.search.results, 'okapi')
  await expect(result).toHaveCount(1)
  await result.getByRole('link', { name: en.search.open }).click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('okapi')
  await page.goBack()
  await expect(page.getByLabel(en.search.query)).toHaveValue('eloge OKAPI')

  await result.getByRole('button', { name: en.review.delete }).click()
  await expect(page.getByRole('dialog')).toContainText(en.deletion.archiveInstead)
  await page.getByRole('dialog').getByRole('button', { name: en.deletion.confirm }).click()
  await expect(page.getByText('0 results')).toBeVisible()
})

test('approbation automatique : son propre dépôt, sans anomalie, est publié dès l\'envoi', async ({ page }) => {
  await signIn(page, AUTO_ADMIN)          // son propre compte : ce réglage change ce que fait « Soumettre »
  await page.goto('/account')
  const toggle = page.getByRole('switch', { name: en.account.autoApprove })
  await toggle.click()
  await expect(toggle).toBeChecked()
  await upload(page, htmlFile('tapir.html', '<h2>Tapir</h2><p>Il dort le jour.</p>'))
  await button(page, en.review.submitAndPublish).click()
  await expect(page.getByText(en.quality.published)).toBeVisible()
  await expect(page.getByText(new RegExp(en.events.automatic_approval))).toBeVisible()
})
