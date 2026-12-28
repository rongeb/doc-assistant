<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useTopicLabel } from '../composables/useTopicLabel.ts'
import type { PublishedDocument } from '../services/documents.ts'
import StatusBadge from './StatusBadge.vue'

const { documents, canArchive, pending } = defineProps<{
  documents: readonly PublishedDocument[]
  canArchive: boolean
  pending: boolean
}>()
const emit = defineEmits<{
  edit: [document: PublishedDocument]
  replace: [document: PublishedDocument]
  archive: [document: PublishedDocument, archived: boolean]
}>()
const { t } = useI18n()
const topicLabel = useTopicLabel()
</script>

<template>
  <section class="space-y-2">
    <h2 class="text-lg font-semibold">{{ t('documents.published') }}</h2>
    <p v-if="!documents.length" class="text-muted">{{ t('documents.none') }}</p>
    <ul v-else class="divide-y divide-default" :aria-label="t('documents.published')">
      <li v-for="d in documents" :key="d.id" class="flex flex-wrap items-center gap-2 py-2">
        <div class="min-w-0 flex-1 basis-52">
          <p class="font-medium break-words">{{ d.title }}</p>
          <p class="text-sm text-muted">{{ topicLabel(d.collection) }}</p>
        </div>
        <StatusBadge :status="d.status" />
        <div class="flex flex-wrap gap-1">
          <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('edit', d)">{{ t('documents.edit') }}</UButton>
          <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('replace', d)">{{ t('documents.replace') }}</UButton>
          <UButton
            v-if="canArchive" size="sm" color="neutral" variant="outline" :disabled="pending"
            @click="emit('archive', d, d.status === 'approved')"
          >
            {{ t(d.status === 'approved' ? 'documents.archive' : 'documents.restore') }}
          </UButton>
        </div>
      </li>
    </ul>
  </section>
</template>
