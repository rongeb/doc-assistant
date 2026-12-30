<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import type { Result } from '../services/quality.ts'

const { result, isNew, passageLabel } = defineProps<{ result: Result; isNew: boolean; passageLabel: (key: string) => string }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()
const quoted = (words: readonly string[]) => words.map((w) => t('quality.quote', { w })).join(', ')
const expected = computed(() => result.expectedPassages.map(passageLabel).join(' ; '))
/** Citations [ref:E1] affichées comme aux visiteurs. */
const answer = computed(() => result.answer?.replace(/\[ref:\s*/g, '[') ?? null)
</script>

<template>
  <div class="space-y-2 rounded-lg border border-default p-4 text-sm">
    <p class="text-base font-medium break-words">
      {{ result.question }}
      <UBadge v-if="isNew" color="warning" variant="soft">{{ t('quality.newFailure') }}</UBadge>
    </p>
    <div v-for="p in result.problems" :key="p.code">
      <p class="font-medium text-warning">{{ t(`quality.problems.${p.code}`, { words: quoted(p.words) }) }}</p>
      <p class="text-muted">{{ t(`quality.hints.${p.code}`) }}</p>
    </div>
    <dl class="space-y-1">
      <div v-if="result.collection">
        <dt class="inline font-medium">{{ t('quality.category') }}</dt>{{ ' ' }}
        <dd class="inline break-words">{{ categoryLabel(result.collection) }}</dd>
      </div>
      <div v-if="expected">
        <dt class="inline font-medium">{{ t('quality.expected') }}</dt>{{ ' ' }}
        <dd class="inline break-words">{{ expected }}</dd>
      </div>
      <div v-if="result.provided.length">
        <dt class="font-medium">{{ t('quality.provided') }}</dt>
        <dd>
          <ol class="list-decimal pl-5">
            <li v-for="p in result.provided" :key="p.key" class="break-words">{{ p.title }} — {{ p.heading }}</li>
          </ol>
        </dd>
      </div>
      <div v-if="answer !== null">
        <dt class="font-medium">{{ t('quality.answer') }}</dt>
        <dd class="break-words whitespace-pre-wrap" :lang="result.locale">{{ answer }}</dd>
      </div>
    </dl>
  </div>
</template>
