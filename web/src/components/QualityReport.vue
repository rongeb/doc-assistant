<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { Check, Result } from '../services/quality.ts'
import QualityResult from './QualityResult.vue'

const { check, pending, passageLabel } = defineProps<{ check: Check; pending: boolean; passageLabel: (key: string) => string }>()
const emit = defineEmits<{ stop: [] }>()
const { t } = useI18n()
const formatDate = useDateFormat()

const isError = (r: Result) => r.problems.some((p) => p.code === 'error')
const passed = computed(() => check.results.filter((r) => !r.problems.length))
const failed = computed(() => check.results.filter((r) => r.problems.length && !isError(r)))
const errors = computed(() => check.results.filter(isError))
const evaluated = computed(() => passed.value.length + failed.value.length)
const color = computed(() => (failed.value.length || !evaluated.value ? 'warning' : 'success'))
const comparison = computed(() => {
  if (!check.comparison) return undefined
  const { broken, fixed } = check.comparison
  if (!broken.length && !fixed.length) return t('quality.unchanged')
  return `${t('quality.broken', broken.length)}, ${t('quality.fixed', fixed.length)}`
})
</script>

<template>
  <section class="space-y-3" :aria-label="t('quality.report')">
    <h2 class="text-lg font-semibold">{{ t('quality.report') }}</h2>
    <p class="text-sm text-muted">
      {{ t(`quality.modes.${check.mode}.name`) }} · {{ formatDate(check.startedAt) }}
      <template v-if="check.startedBy"> · {{ check.startedBy }}</template>
    </p>

    <div v-if="check.status === 'running'" class="space-y-2">
      <p role="status">{{ t('quality.progress', { checked: check.checked, total: check.total }) }}</p>
      <UProgress :model-value="check.checked" :max="check.total" :aria-label="t('quality.report')" />
      <p class="text-sm text-muted">{{ t('quality.background') }}</p>
      <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('stop')">{{ t('quality.stop') }}</UButton>
    </div>
    <UAlert v-else-if="check.status === 'failed'" color="error" variant="soft" :title="t('quality.aborted')" :description="t('quality.abortedHint')" />
    <UAlert
      v-else-if="check.status === 'stopped'" color="neutral" variant="soft"
      :title="t('quality.stopped', { checked: check.checked, total: check.total })"
    />

    <UAlert
      v-if="check.status !== 'running' && evaluated" :color="color" variant="soft" :description="comparison"
      :title="t(`quality.modes.${check.mode}.result`, { n: passed.length, total: evaluated }, passed.length)"
    />

    <p v-if="errors.length" class="text-sm text-warning">{{ t('quality.notChecked', errors.length) }}</p>
    <ul v-if="failed.length" class="space-y-3" :aria-label="t('quality.failures')">
      <li v-for="r in failed" :key="r.questionId">
        <QualityResult :result="r" :is-new="check.comparison?.broken.includes(r.questionId) ?? false" :passage-label="passageLabel" />
      </li>
    </ul>
    <details v-if="passed.length" class="text-sm">
      <summary class="cursor-pointer pointer-coarse:py-3">{{ t('quality.successes', passed.length) }}</summary>
      <ul class="mt-2 space-y-3">
        <li v-for="r in passed" :key="r.questionId"><QualityResult :result="r" :is-new="false" :passage-label="passageLabel" /></li>
      </ul>
    </details>
  </section>
</template>
