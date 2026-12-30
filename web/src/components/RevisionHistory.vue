<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { RevisionEvent } from '../services/documents.ts'

const { events } = defineProps<{ events: readonly RevisionEvent[] }>()
const { t } = useI18n()
const formatDate = useDateFormat()
</script>

<template>
  <section class="space-y-2">
    <h2 class="text-lg font-semibold">{{ t('review.history') }}</h2>
    <ul class="space-y-1 text-sm">
      <li v-for="(e, i) in events" :key="i">
        {{ formatDate(e.at) }} — {{ t(e.automatic ? 'events.automatic_approval' : `events.${e.action}`) }}, {{ e.userName }}
        <strong v-if="e.own"> ({{ t('review.selfApproved') }})</strong>
      </li>
    </ul>
  </section>
</template>
