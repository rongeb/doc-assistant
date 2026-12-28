<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { LOCALES, setLocale, type Locale } from '../i18n.ts'

const { t, locale } = useI18n()
const codes = Object.keys(LOCALES) as Locale[]
</script>

<template>
  <div role="group" :aria-label="t('language.label')" class="flex gap-1">
    <UButton
      v-for="code in codes" :key="code" size="sm" color="neutral" class="justify-center"
      :variant="code === locale ? 'soft' : 'ghost'" :aria-pressed="code === locale"
      :lang="code" :aria-label="LOCALES[code]" @click="setLocale(code)"
    >
      {{ code.toUpperCase() }}
    </UButton>
  </div>
</template>
