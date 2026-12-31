import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { ADMIN, FRONT } from './scenarios.ts'

test('un document classé par catégorie, puis une question limitée à cette catégorie', async ({ page }) => {
  await signIn(page, ADMIN)
  await page.goto('/categories')
  await page.getByLabel(en.categories.new).fill('Java')
  await page.getByRole('button', { name: en.categories.add, exact: true }).click()
  await expect(page.getByRole('listitem').filter({ hasText: 'Java' })).toBeVisible()

  await page.goto('/documents')
  await page.getByLabel(en.categories.label, { exact: true }).first().click()
  await page.getByRole('option', { name: 'Java', exact: true }).click()
  await page.locator('input[type=file]').setInputFiles(htmlFile('java.html', '<h1>Java</h1><h2>Collections</h2><p>Une liste Java garde ses livres dans leur ordre.</p>'))
  await page.getByRole('button', { name: en.upload.send, exact: true }).click()
  await expect(page.getByRole('button', { name: en.review.save })).toBeVisible()
  await expect(page.getByLabel(en.categories.label, { exact: true })).toHaveText('Java')
  await page.getByRole('button', { name: en.review.submit }).click()
  await page.getByRole('button', { name: en.review.approve }).click()
  await expect(page.getByText(en.status.approved, { exact: true })).toBeVisible()

  const ask = async () => {
    const answer = page.waitForResponse('**/api/questions')
    await page.getByRole('textbox').fill('Combien de jours garder ses livres ?')
    await page.getByRole('textbox').press('Enter')
    const sources = (await (await answer).text()).match(/event: sources\ndata: (.*)/)![1]!
    return new Set((JSON.parse(sources) as { document: string }[]).map((s) => s.document))
  }
  await page.goto('/')
  const menu = page.getByLabel(en.categories.label, { exact: true })
  await expect(menu).toHaveText(en.categories.generalAll)
  expect((await ask()).size).toBeGreaterThan(1)

  await menu.click()
  await page.getByRole('option', { name: 'Java', exact: true }).click()
  expect([...await ask()]).toEqual(['Java'])
  await expect(page.getByText('Searched in category: Java')).toBeVisible()

  await page.reload()
  await expect(menu).toHaveText('Java')
})

test('renommer puis supprimer une catégorie déplace ses documents', async ({ page }) => {
  await signIn(page, ADMIN)
  const headers = { origin: FRONT }
  await page.request.post('/api/collections', { data: { name: 'Brouillon' }, headers })
  const multipart = { file: htmlFile('note.html', '<h2>Note</h2><p>Texte.</p>') }
  const { id } = await (await page.request.post('/api/revisions?collection=Brouillon', { multipart, headers })).json()

  await page.goto('/categories')
  const line = (name: string) => page.getByRole('listitem').filter({ hasText: name })
  await line('Brouillon').getByRole('button', { name: en.categories.rename }).click()
  await page.getByLabel('New name of').fill('Notes internes')
  await page.keyboard.press('Enter')
  await line('Notes internes').getByRole('button', { name: en.review.delete }).click()
  await page.getByRole('dialog').getByRole('button', { name: en.categories.confirmDelete }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(line('Notes internes')).toHaveCount(0)
  await page.goto(`/documents/${id}`)
  await expect(page.getByLabel(en.categories.label, { exact: true })).toHaveText(en.categories.general)
})
