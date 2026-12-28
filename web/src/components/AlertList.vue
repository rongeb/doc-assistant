<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { Alert } from '../services/documents.ts'

const { alerts } = defineProps<{ alerts: readonly Alert[] }>()
const { t } = useI18n()
</script>

<template>
  <UAlert v-if="alerts.length" color="warning" variant="soft" :title="t('review.alerts', alerts.length)">
    <template #description>
      <ul class="list-disc pl-4">
        <li v-for="(a, i) in alerts" :key="i">{{ t(`alerts.${a.code}`, a.params) }}</li>
      </ul>
    </template>
  </UAlert>
  <UAlert v-else color="success" variant="soft" :title="t('review.noAlert')" :description="t('review.noAlertHint')" />
</template>
