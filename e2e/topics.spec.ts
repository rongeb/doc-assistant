import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { ADMIN } from './scenarios.ts'

test('un document classé par thème, puis une question limitée à ce thème', async ({ page }) => {
  await signIn(page, ADMIN)
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles(htmlFile('java.html', '<h1>Java</h1><h2>Collections</h2><p>Une liste Java garde ses livres dans leur ordre.</p>'))
  await page.getByRole('button', { name: en.upload.send, exact: true }).click()
  const topic = page.getByLabel(en.fields.collection, { exact: true })
  await topic.click()
  await expect(page.getByRole('option', { name: 'example', exact: true })).toBeVisible()
  await topic.fill('Java')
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
  const menu = page.getByLabel(en.topics.label, { exact: true })
  await expect(menu).toHaveText(en.topics.all)
  expect((await ask()).size).toBeGreaterThan(1)

  await menu.click()
  await page.getByRole('option', { name: 'Java', exact: true }).click()
  expect([...await ask()]).toEqual(['Java'])
  await expect(page.getByText('Searched in topic: Java')).toBeVisible()

  await page.reload()
  await expect(menu).toHaveText('Java')
})
