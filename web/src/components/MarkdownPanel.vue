<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import MarkdownView from './MarkdownView.vue'

const VIEWS = ['rendered', 'raw'] as const

/** Document converti : mis en forme pour la lecture, ou en texte brut pour la correction. */
const { editable } = defineProps<{ editable: boolean }>()
const markdown = defineModel<string>({ required: true })
const { t } = useI18n()
const view = shallowRef<typeof VIEWS[number]>(editable ? 'raw' : 'rendered')
</script>

<template>
  <section class="flex h-[70vh] min-h-80 min-w-0 flex-col gap-2">
    <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-3">
      <h2 class="text-lg font-semibold">{{ t('review.converted') }}</h2>
      <div role="group" :aria-label="t('review.view')" class="flex gap-1">
        <UButton
          v-for="v in VIEWS" :key="v" size="sm" color="neutral" :variant="view === v ? 'solid' : 'outline'" :aria-pressed="view === v" @click="view = v"
        >
          {{ t(`review.views.${v}`) }}
        </UButton>
      </div>
    </div>
    <UTextarea
      v-if="view === 'raw'" v-model="markdown" :readonly="!editable" :aria-label="t('review.converted')" class="min-h-0 w-full flex-1"
      :ui="{ base: 'h-full resize-none bg-elevated/50 p-4 font-mono text-sm/6' }"
    />
    <div
      v-else tabindex="0" role="region" :aria-label="t('review.converted')"
      class="min-h-0 flex-1 overflow-auto rounded-lg border-2 border-accented bg-default p-4"
    >
      <MarkdownView :markdown="markdown" />
    </div>
  </section>
</template>
