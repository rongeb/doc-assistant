<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { RevisionSummary } from '../services/documents.ts'
import StatusBadge from './StatusBadge.vue'

const { title, revisions } = defineProps<{ title: string; revisions: readonly RevisionSummary[] }>()
const { t } = useI18n()
const formatDate = useDateFormat()
</script>

<template>
  <section class="space-y-2">
    <h2 class="text-lg font-semibold">{{ title }}</h2>
    <p v-if="!revisions.length" class="text-muted">{{ t('documents.none') }}</p>
    <ul v-else class="divide-y divide-default" :aria-label="title">
      <li v-for="r in revisions" :key="r.id" class="flex flex-wrap items-center gap-2 py-2">
        <div class="min-w-0 flex-1 basis-52">
          <ULink :to="`/documents/${r.id}`" class="font-medium underline break-words pointer-coarse:inline-block pointer-coarse:py-2">{{ r.title }}</ULink>
          <p class="text-sm text-muted">{{ r.authorName }} · {{ formatDate(r.updatedAt) }}</p>
        </div>
        <span v-if="r.alertCount" class="text-sm text-warning">{{ t('review.alerts', r.alertCount) }}</span>
        <StatusBadge :status="r.status" />
      </li>
    </ul>
  </section>
</template>
