<script setup lang="ts">
import { en, fr } from '@nuxt/ui/locale'
import { useI18n } from 'vue-i18n'
import AppHeader from './components/AppHeader.vue'
import type { Locale } from './i18n.ts'

const uiLocales = { en, fr }
const { locale } = useI18n<[], Locale>()
</script>

<template>
  <UApp :locale="uiLocales[locale]">
    <UContainer class="py-4" :class="$route.meta.wide ? 'max-w-6xl' : 'max-w-3xl'">
      <AppHeader />
      <main class="space-y-4">
        <!-- d'un document à l'autre, tout repart de zéro : ni l'ancien contenu, ni une case déjà cochée -->
        <RouterView :key="$route.path" />
      </main>
    </UContainer>
  </UApp>
</template>
