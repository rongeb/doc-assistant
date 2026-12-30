<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import { LOCALES } from '../i18n.ts'
import type { ReferenceQuestion } from '../services/quality.ts'

const { questions, pending, passageLabel } = defineProps<{
  questions: readonly ReferenceQuestion[]
  pending: boolean
  passageLabel: (key: string) => string
}>()
const emit = defineEmits<{ edit: [question: ReferenceQuestion]; remove: [question: ReferenceQuestion] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()
const describe = (q: ReferenceQuestion) => [
  LOCALES[q.locale], ...(q.collection === null ? [] : [categoryLabel(q.collection)]),
  q.expectedPassages.map(passageLabel).join(' ; ') || t('quality.offTopic'),
].join(' · ')
</script>

<template>
  <ul class="divide-y divide-default" :aria-label="t('quality.references')">
    <li v-for="q in questions" :key="q.id" class="flex flex-wrap items-center gap-2 py-3">
      <div class="min-w-0 flex-1 basis-60">
        <p class="font-medium break-words" :lang="q.locale">{{ q.question }}</p>
        <p class="text-sm break-words text-muted">
          {{ describe(q) }}
        </p>
      </div>
      <div class="flex gap-1">
        <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('edit', q)">{{ t('documents.edit') }}</UButton>
        <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('remove', q)">{{ t('review.delete') }}</UButton>
      </div>
    </li>
  </ul>
</template>
