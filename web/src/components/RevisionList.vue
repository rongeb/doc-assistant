<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { RevisionSummary } from '../services/documents.ts'
import StatusBadge from './StatusBadge.vue'

const { label, revisions } = defineProps<{ label: string; revisions: readonly RevisionSummary[] }>()
const { t } = useI18n()
const formatDate = useDateFormat()
</script>

<template>
  <p v-if="!revisions.length" class="text-muted">{{ t('documents.none') }}</p>
  <ul v-else class="max-h-[min(28rem,60vh)] divide-y divide-default overflow-y-auto pr-2" :aria-label="label">
    <li v-for="r in revisions" :key="r.id" class="flex flex-wrap items-center gap-2 py-2">
      <div class="min-w-0 flex-1 basis-52">
        <ULink :to="`/documents/${r.id}`" class="font-medium underline break-words pointer-coarse:inline-block pointer-coarse:py-2">{{ r.title }}</ULink>
        <p class="text-sm text-muted">{{ r.authorName }} · {{ formatDate(r.updatedAt) }}</p>
      </div>
      <span v-if="r.alertCount" class="text-sm text-warning">{{ t('review.alerts', r.alertCount) }}</span>
      <StatusBadge :status="r.status" />
    </li>
  </ul>
</template>
