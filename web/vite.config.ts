import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vitest/config'

// Au doigt, une cible de 44 px évite les appuis à côté ; à la souris, les tailles d'origine conviennent
const touchTarget = { slots: { base: 'pointer-coarse:min-h-11 pointer-coarse:min-w-11' } }
// Survol moins pâle que celui d'origine (75 %), pour que le texte blanc reste lisible
const readableHover = { color: 'primary', variant: 'solid', class: 'hover:bg-primary/90 active:bg-primary/90' } as const

export default defineConfig({
  plugins: [vue(), ui({ ui: { button: { ...touchTarget, compoundVariants: [readableHover] }, input: touchTarget } })],
  // l'application n'utilise que l'API Composition de vue-i18n
  define: { __VUE_I18N_LEGACY_API__: false },
  // « dev » et « preview » relaient l'API vers Fastify
  server: { proxy: { '/api': process.env.API_URL ?? 'http://127.0.0.1:3000' } },
  // Composants montés avec le vrai Nuxt UI, compilé comme l'application
  test: {
    environment: 'happy-dom',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    server: { deps: { inline: ['@nuxt/ui'] } },
  },
})
