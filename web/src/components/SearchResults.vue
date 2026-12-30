<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import { useDateFormat } from '../composables/useDateFormat.ts'
import type { SearchResult } from '../services/documents.ts'
import DocumentActions from './DocumentActions.vue'
import StatusBadge from './StatusBadge.vue'

const { results } = defineProps<{ results: readonly SearchResult[] }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()
const formatDate = useDateFormat()

const isDocument = (r: SearchResult) => r.status === 'approved' || r.status === 'archived'
const describe = (r: SearchResult) => [categoryLabel(r.collection), r.source, r.authorName, formatDate(r.updatedAt)].filter(Boolean).join(' · ')
</script>

<template>
  <ul v-if="results.length" class="divide-y divide-default" :aria-label="t('search.results')">
    <li v-for="r in results" :key="`${r.documentId} ${r.revisionId} ${r.status}`" class="flex flex-wrap items-center gap-2 py-3">
      <div class="min-w-0 flex-1 basis-60">
        <p class="font-medium break-words">{{ r.title }}</p>
        <p class="text-sm break-words text-muted">{{ describe(r) }}</p>
      </div>
      <StatusBadge :status="r.status" />
      <div class="flex flex-wrap gap-1">
        <UButton v-if="r.revisionId" size="sm" color="neutral" variant="outline" :to="`/documents/${r.revisionId}`">{{ t('search.open') }}</UButton>
        <DocumentActions
          v-if="isDocument(r)" :document-id="r.documentId" :title="r.title" :archived="r.status === 'archived'" :version-count="r.versionCount"
          @changed="emit('changed')"
        />
      </div>
    </li>
  </ul>
</template>
