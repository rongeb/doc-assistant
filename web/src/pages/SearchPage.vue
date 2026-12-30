<script setup lang="ts">
import { computed, reactive, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import CategoryFilter from '../components/CategoryFilter.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import SearchResults from '../components/SearchResults.vue'
import { useCategories } from '../composables/useCategories.ts'
import { useDocumentSearch } from '../composables/useDocumentSearch.ts'
import { REVISION_STATUSES, type RevisionStatus, type SearchFilters } from '../services/documents.ts'

const ALL = 'all'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { names } = useCategories()
watchEffect(() => { document.title = t('search.title') })

/** Repris de l'adresse : « Précédent » retrouve la même recherche. */
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const form = reactive({
  q: text(route.query.q),
  status: REVISION_STATUSES.find((s) => s === route.query.status) ?? ALL as RevisionStatus | typeof ALL,
  category: text(route.query.category) || null,
  page: Math.max(1, Math.trunc(Number(route.query.page)) || 1),
})
// Un autre filtre donne une autre liste : on revient à sa première page
watch(() => [form.q, form.status, form.category], () => { form.page = 1 }, { flush: 'sync' })

const filters = computed<SearchFilters>(() => ({ q: form.q.trim(), status: form.status === ALL ? null : form.status, category: form.category, page: form.page }))
const { results, errorCode, refresh } = useDocumentSearch(filters)
watch(filters, ({ q, status, category, page }) => {
  void router.replace({ query: { q: q || undefined, status: status ?? undefined, category: category ?? undefined, page: page > 1 ? page : undefined } })
})

const statusItems = computed(() => [{ value: ALL, label: t('search.allStatuses') }, ...REVISION_STATUSES.map((value) => ({ value, label: t(`status.${value}`) }))])
const pageCount = computed(() => (results.value ? Math.max(1, Math.ceil(results.value.total / results.value.pageSize)) : 1))
</script>

<template>
  <UButton to="/documents" variant="link" class="px-0">{{ t('review.back') }}</UButton>
  <h1 class="text-2xl font-semibold">{{ t('search.title') }}</h1>
  <p class="text-muted">{{ t('search.description') }}</p>
  <form role="search" class="space-y-3" @submit.prevent>
    <UFormField :label="t('search.query')">
      <UInput v-model="form.q" type="search" :maxlength="200" autocomplete="off" autofocus class="w-full" />
    </UFormField>
    <div class="grid gap-3 sm:grid-cols-2">
      <UFormField :label="t('search.status')">
        <USelect v-model="form.status" :items="statusItems" class="w-full max-w-xs pointer-coarse:min-h-11" />
      </UFormField>
      <CategoryFilter v-model="form.category" :categories="names" />
    </div>
  </form>
  <ErrorAlert v-if="errorCode" :code="errorCode" />

  <template v-if="results">
    <p role="status" class="text-sm text-muted">{{ t('search.count', results.total) }}</p>
    <SearchResults :results="results.items" @changed="refresh" />
    <nav v-if="pageCount > 1 || form.page > 1" :aria-label="t('search.pages')" class="flex flex-wrap items-center gap-2">
      <UButton color="neutral" variant="outline" :disabled="form.page <= 1" @click="form.page--">{{ t('search.previous') }}</UButton>
      <span class="text-sm">{{ t('search.page', { page: form.page, total: pageCount }) }}</span>
      <UButton color="neutral" variant="outline" :disabled="form.page >= pageCount" @click="form.page++">{{ t('search.next') }}</UButton>
    </nav>
  </template>
</template>
