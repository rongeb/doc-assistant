import en from '../web/src/locales/en.json' with { type: 'json' }
import { expect, htmlFile, signIn, test } from './base.ts'
import { ADMIN, CONTRIBUTOR, FRONT, QUESTIONS } from './scenarios.ts'

const q = en.quality

// Un seul test pour tous les contrôles : le serveur n'en mène qu'un à la fois
test('questions de référence, contrôle rapide, contrôle complet et rapport', async ({ page }) => {
  await signIn(page, ADMIN)
  // une question de visiteur mal notée ; ses mots sont ceux du passage : les documents des autres tests n'y changent rien
  const visitor = 'Durée du prêt prolongé pour un livre, un film ou un jeu ?'
  const answer = await (await page.request.post('/api/questions', { data: { question: visitor }, headers: { origin: FRONT } })).text()
  const { exchangeId } = JSON.parse(answer.match(/event: done\ndata: (.*)/)![1]!)
  await page.request.post('/api/feedback', { data: { exchangeId, value: -1 }, headers: { origin: FRONT } })

  await page.goto('/')
  await page.getByRole('link', { name: en.nav.quality }).click()
  await expect(page).toHaveTitle(q.title)
  const references = page.getByRole('list', { name: q.references })
  await expect(references.getByText('How long can I keep a film?')).toBeVisible()

  const asked = page.getByRole('list', { name: q.visitors }).getByRole('listitem').filter({ hasText: visitor })
  await expect(asked).toContainText('1 negative rating')
  const rating = async (name: string) => {
    await page.getByLabel(q.rating, { exact: true }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await rating(q.ratings.good)
  await expect(asked).toHaveCount(0)
  await rating(q.ratings.bad)
  await expect(asked).toBeVisible()
  await page.getByLabel(q.to, { exact: true }).fill('2020-01-01')
  await expect(page.getByText(q.noVisitorQuestion)).toBeVisible()
  await page.getByLabel(q.to, { exact: true }).fill('')
  await page.getByLabel(q.from, { exact: true }).fill('2020-01-01')
  await asked.getByRole('button', { name: q.follow }).click()
  await expect(page.getByLabel(q.question, { exact: true })).toHaveValue(visitor)
  await expect(page.getByLabel(q.question, { exact: true })).toBeFocused()
  await expect(page.getByRole('button', { name: q.add, exact: true })).toBeDisabled()
  await page.getByLabel(q.passages).click()
  await page.keyboard.type('2.1')
  await page.getByRole('option', { name: /2\.1 Durée du prêt/ }).click()
  await page.keyboard.press('Escape')
  await page.getByLabel(q.mustContain).fill('21 days\n10 games')
  await page.getByRole('button', { name: q.add, exact: true }).click()
  await expect(references.getByRole('listitem').filter({ hasText: visitor })).toContainText('2.1 Durée du prêt')

  await page.getByRole('button', { name: q.addQuestion }).click()
  await page.getByLabel(q.question, { exact: true }).fill(QUESTIONS.outOfScope)
  await page.getByRole('checkbox', { name: q.offTopic }).check()
  await page.getByRole('button', { name: q.add, exact: true }).click()
  await expect(references.getByRole('listitem')).toHaveCount(3)

  const report = page.getByRole('region', { name: q.report })
  await page.getByRole('button', { name: q.modes.search.start }).click()
  await expect(report).toContainText('2 questions out of 2 find the right passage')

  await page.getByRole('button', { name: q.modes.full.start }).click()
  await expect(report).toContainText('2 questions out of 3 pass')
  await expect(report).toContainText('Missing from the answer: “10 games”')
  await expect(report).toContainText('You can keep a book for 21 days [E1].')

  await references.getByRole('listitem').filter({ hasText: visitor }).getByRole('button', { name: en.documents.edit }).click()
  await page.getByLabel(q.mustContain).fill('21 days')
  await page.getByRole('button', { name: q.save, exact: true }).click()
  await expect(page.getByLabel(q.mustContain)).toHaveCount(0)
  await page.getByRole('button', { name: q.modes.full.start }).click()
  await expect(report).toContainText('3 questions out of 3 pass')
  await expect(report).toContainText('0 new failures since the previous check, 1 question fixed')

  await references.getByRole('listitem').filter({ hasText: visitor }).getByRole('button', { name: en.review.delete }).click()
  await page.getByRole('dialog').getByRole('button', { name: en.deletion.confirm }).click()
  await expect(references.getByRole('listitem')).toHaveCount(2)
})

test('un contributeur n\'y a pas accès', async ({ page }) => {
  await signIn(page, CONTRIBUTOR)
  await page.goto('/quality')
  await expect(page).toHaveURL('/documents')
  await expect(page.getByRole('link', { name: en.nav.quality })).toHaveCount(0)
})

test('après une validation, le contrôle est suggéré', async ({ page }) => {
  await signIn(page, ADMIN)
  await page.goto('/documents')
  await page.locator('input[type=file]').setInputFiles(htmlFile('suggestion.html', '<h1>Vélos</h1><h2>Garage</h2><p>Les vélos se garent dans la cour.</p>'))
  await page.getByRole('button', { name: en.upload.send, exact: true }).click()
  await page.getByRole('button', { name: en.review.submit }).click()
  await page.getByRole('button', { name: en.review.approve }).click()
  await page.getByRole('link', { name: q.goCheck }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(q.title)
})
