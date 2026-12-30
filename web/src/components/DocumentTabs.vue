<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import type { PublishedDocument, RevisionSummary } from '../services/documents.ts'
import PublishedList from './PublishedList.vue'
import RevisionList from './RevisionList.vue'

const { revisions, documents, isAdmin } = defineProps<{
  revisions: readonly RevisionSummary[]
  documents: readonly PublishedDocument[]
  isAdmin: boolean
}>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const route = useRoute()
const router = useRouter()

const toReview = computed(() => revisions.filter((r) => r.status === 'submitted'))
const others = computed(() => (isAdmin ? revisions.filter((r) => r.status !== 'submitted') : revisions))
const tabs = computed(() => [
  ...(isAdmin ? [{ value: 'review', slot: 'review' as const, label: t('documents.toReview'), badge: toReview.value.length }] : []),
  { value: 'published', slot: 'published' as const, label: t('documents.published'), badge: documents.length },
  { value: 'history', slot: 'history' as const, label: t(isAdmin ? 'documents.history' : 'documents.mine'), badge: others.value.length },
])
/** Dans l'adresse : « Précédent » ramène au même onglet. Sans choix, ce qui attend une décision passe d'abord. */
const tab = computed({
  get: () => tabs.value.find((item) => item.value === route.query.tab)?.value ?? (toReview.value.length && isAdmin ? 'review' : 'published'),
  set: (value) => { void router.replace({ query: { ...route.query, tab: value } }) },
})
</script>

<template>
  <UTabs v-model="tab" :items="tabs" variant="link" color="primary" :ui="{ list: 'overflow-x-auto', trigger: 'shrink-0 pointer-coarse:min-h-11' }">
    <template #review><RevisionList :label="t('documents.toReview')" :revisions="toReview" /></template>
    <template #published><PublishedList :documents="documents" @changed="emit('changed')" /></template>
    <template #history><RevisionList :label="t(isAdmin ? 'documents.history' : 'documents.mine')" :revisions="others" /></template>
  </UTabs>
</template>
