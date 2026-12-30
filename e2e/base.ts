import { randomInt } from 'node:crypto'
import { test as base, type Page } from '@playwright/test'
import { FRONT, PASSWORD } from './scenarios.ts'

export { expect } from '@playwright/test'

/** Une adresse IP par test : la limite de débit reste active sans que les tests se gênent. */
export const test = base.extend({
  extraHTTPHeaders: async ({}, use) => {
    await use({ 'x-forwarded-for': `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}` })
  },
})

/** Ouvre une session sans passer par l'écran, qui a son propre test. */
export async function signIn(page: Page, email: string) {
  const res = await page.request.post('/api/auth/login', { data: { email, password: PASSWORD }, headers: { origin: FRONT } })
  if (!res.ok()) throw new Error(`Connexion refusée : ${res.status()}`)
}

/** Onglet de la page Documents ; son nom est suivi du nombre de documents. */
export const openTab = (page: Page, name: string) => page.getByRole('tab', { name }).click()

export const htmlFile = (name: string, body: string) =>
  ({ name, mimeType: 'text/html', buffer: Buffer.from(`<main>${body}</main>`) })
