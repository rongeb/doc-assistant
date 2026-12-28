<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { CheckSummary } from '../services/quality.ts'

const { checks, openId = undefined, pending } = defineProps<{ checks: readonly CheckSummary[]; openId?: string; pending: boolean }>()
const emit = defineEmits<{ open: [id: string] }>()
const { t } = useI18n()
const formatDate = useDateFormat()
</script>

<template>
  <section class="space-y-2">
    <h2 class="text-lg font-semibold">{{ t('quality.history') }}</h2>
    <ul class="divide-y divide-default" :aria-label="t('quality.history')">
      <li v-for="c in checks" :key="c.id" class="flex flex-wrap items-center gap-2 py-2">
        <div class="min-w-0 flex-1 basis-52">
          <p>{{ formatDate(c.startedAt) }}</p>
          <p class="text-sm text-muted">
            {{ t(`quality.modes.${c.mode}.name`) }} · {{ t('quality.score', { passed: c.passed, total: c.checked }) }}
            <template v-if="c.status !== 'done'"> · {{ t(`quality.status.${c.status}`) }}</template>
          </p>
        </div>
        <UButton
          size="sm" color="neutral" variant="outline" :disabled="pending || c.id === openId"
          :aria-label="t('quality.openReport', { date: formatDate(c.startedAt) })" @click="emit('open', c.id)"
        >
          {{ t('quality.open') }}
        </UButton>
      </li>
    </ul>
  </section>
</template>
