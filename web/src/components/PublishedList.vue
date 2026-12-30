<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { sameCategory } from '../categories.ts'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import { foldText } from '../fold-text.ts'
import type { PublishedDocument } from '../services/documents.ts'
import CategoryFilter from './CategoryFilter.vue'
import DocumentActions from './DocumentActions.vue'
import StatusBadge from './StatusBadge.vue'

const { documents } = defineProps<{ documents: readonly PublishedDocument[] }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

const title = shallowRef('')
const category = shallowRef<string | null>(null)
const categories = computed(() => [...new Set(documents.map((d) => d.collection))].sort((a, b) => categoryLabel(a).localeCompare(categoryLabel(b))))
const shown = computed(() => {
  const words = foldText(title.value).split(/\s+/)
  const wanted = category.value
  return documents.filter((d) => (wanted === null || sameCategory(d.collection, wanted)) && words.every((word) => foldText(d.title).includes(word)))
})
</script>

<template>
  <p v-if="!documents.length" class="text-muted">{{ t('documents.none') }}</p>
  <div v-else class="space-y-3">
    <div class="grid gap-3 sm:grid-cols-2">
      <UFormField :label="t('documents.searchTitle')">
        <UInput v-model="title" type="search" autocomplete="off" class="w-full" />
      </UFormField>
      <CategoryFilter v-model="category" :categories="categories" />
    </div>
    <p v-if="!shown.length" class="text-muted" role="status">{{ t('documents.noMatch') }}</p>
    <ul v-else class="max-h-[min(28rem,60vh)] divide-y divide-default overflow-y-auto pr-2" :aria-label="t('documents.published')">
      <li v-for="d in shown" :key="d.id" class="flex flex-wrap items-center gap-2 py-2">
        <div class="min-w-0 flex-1 basis-52">
          <p class="font-medium break-words">{{ d.title }}</p>
          <p class="text-sm text-muted">{{ categoryLabel(d.collection) }}</p>
        </div>
        <StatusBadge :status="d.status" />
        <DocumentActions
          :document-id="d.id" :title="d.title" :archived="d.status === 'archived'" :version-count="d.versionCount" @changed="emit('changed')"
        />
      </li>
    </ul>
  </div>
</template>
