<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/** Déplié à la première visite ; ensuite, à la demande. */
const { open } = defineProps<{ open: boolean }>()
const { t } = useI18n()
</script>

<template>
  <details :open="open" class="rounded-lg border border-default p-4">
    <summary class="cursor-pointer font-semibold pointer-coarse:py-2">{{ t('quality.guide.title') }}</summary>
    <div class="mt-3 space-y-4 text-sm">
      <p>{{ t('quality.guide.purpose') }}</p>

      <ol class="list-decimal space-y-1 pl-5">
        <li v-for="step in (['upload', 'review', 'approve'] as const)" :key="step">{{ t(`quality.guide.steps.${step}`) }}</li>
        <li><strong>{{ t('quality.guide.steps.check') }}</strong></li>
      </ol>

      <div>
        <h2 class="font-semibold">{{ t('quality.guide.when') }}</h2>
        <dl class="mt-1 space-y-2">
          <div v-for="mode in (['search', 'full', 'none'] as const)" :key="mode">
            <dt class="font-medium">{{ t(`quality.guide.moments.${mode}.name`) }}</dt>
            <dd class="text-muted">{{ t(`quality.guide.moments.${mode}.text`) }}</dd>
          </div>
        </dl>
      </div>

      <div>
        <h2 class="font-semibold">{{ t('quality.guide.questions') }}</h2>
        <p class="mt-1 text-muted">{{ t('quality.guide.questionsText') }}</p>
      </div>
      <div>
        <h2 class="font-semibold">{{ t('quality.guide.failure') }}</h2>
        <p class="mt-1 text-muted">{{ t('quality.guide.failureText') }}</p>
      </div>
    </div>
  </details>
</template>
