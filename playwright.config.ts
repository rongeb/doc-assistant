import { defineConfig, devices } from '@playwright/test'
import { FRONT } from './e2e/scenarios.ts'

// Ports réservés aux essais : les serveurs de développement peuvent rester ouverts
const API = 'http://127.0.0.1:3210'

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 5,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // navigateur en français : l'affichage doit quand même démarrer en anglais
  use: { baseURL: FRONT, locale: 'fr-FR', trace: 'retain-on-failure', screenshot: 'only-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testIgnore: 'mobile.spec.ts' },
    { name: 'mobile', use: { ...devices['Pixel 7'] }, testMatch: 'mobile.spec.ts' },
  ],
  webServer: [
    { command: 'node e2e/server.ts', url: `${API}/api/health`, env: { PORT: '3210' } },
    // le front est testé tel qu'il sera livré, une fois construit
    {
      command: 'npm run build -w web && npm run preview -w web -- --host 127.0.0.1 --port 4210 --strictPort',
      url: FRONT, env: { API_URL: API },
    },
  ],
})
