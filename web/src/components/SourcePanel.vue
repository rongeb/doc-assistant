<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/** Texte d'origine, à comparer avec le document converti. */
const { text, fileName, href } = defineProps<{ text: string; fileName: string | null; href: string }>()
const { t } = useI18n()
</script>

<template>
  <section class="flex h-[70vh] min-h-80 min-w-0 flex-col gap-2">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
      <h2 class="text-lg font-semibold">{{ t('review.source') }}</h2>
      <UButton
        :to="href" external download size="sm" color="neutral" variant="outline"
        :aria-label="t('review.download', { name: fileName })" :title="fileName ?? undefined"
      >
        {{ t('review.downloadShort') }}
      </UButton>
    </div>
    <!-- interpolation : le contenu déposé est échappé, jamais interprété -->
    <div
      tabindex="0" role="region" :aria-label="t('review.source')"
      class="min-h-0 flex-1 overflow-auto rounded-lg border border-accented bg-elevated/50 p-4 text-base/7 break-words whitespace-pre-wrap"
    >{{ text }}</div>
  </section>
</template>
