<script setup lang="ts">
import { watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'

const { t } = useI18n()
const SECTIONS = ['subject', 'size', 'headings', 'tables', 'scans', 'dates', 'synonyms', 'personal'] as const
watchEffect(() => { document.title = t('guide.title') })
</script>

<template>
  <UButton to="/documents" variant="link" class="px-0">{{ t('review.back') }}</UButton>
  <h1 class="text-2xl font-semibold">{{ t('guide.title') }}</h1>
  <p class="text-muted">{{ t('guide.description') }}</p>

  <section v-for="section in SECTIONS" :key="section" class="space-y-3 rounded-lg border border-default p-4">
    <h2 class="text-lg font-semibold">{{ t(`guide.sections.${section}.title`) }}</h2>
    <p>{{ t(`guide.sections.${section}.text`) }}</p>
    <dl class="grid gap-3 text-sm sm:grid-cols-2">
      <div v-for="kind in (['avoid', 'prefer'] as const)" :key="kind" class="rounded-md bg-elevated/50 p-3">
        <dt class="font-semibold" :class="kind === 'avoid' ? 'text-error' : 'text-success'">{{ t(`guide.${kind}`) }}</dt>
        <dd class="mt-1 whitespace-pre-line">{{ t(`guide.sections.${section}.${kind}`) }}</dd>
      </div>
    </dl>
  </section>

  <section class="space-y-2">
    <h2 class="text-lg font-semibold">{{ t('guide.after') }}</h2>
    <p>{{ t('guide.afterText') }}</p>
  </section>
</template>
