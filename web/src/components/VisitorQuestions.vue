<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import { useDateFormat } from '../composables/useDateFormat.ts'
import { RATINGS, type VisitorQuestion, type VisitorQuestionFilters } from '../services/quality.ts'

const ALL = 'all'

const { questions, hasMore, loading, disabled } = defineProps<{
  questions: readonly VisitorQuestion[]
  hasMore: boolean
  loading: boolean
  disabled: boolean
}>()
const filters = defineModel<VisitorQuestionFilters>('filters', { required: true })
const emit = defineEmits<{ follow: [question: VisitorQuestion]; more: [] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()
const formatDate = useDateFormat()

const change = (changed: Partial<VisitorQuestionFilters>) => { filters.value = { ...filters.value, ...changed } }
// Le menu refuse une valeur vide
const rating = computed({ get: () => filters.value.rating ?? ALL, set: (value) => change({ rating: value === ALL ? null : value }) })
const from = computed({ get: () => filters.value.from, set: (value) => change({ from: value }) })
const to = computed({ get: () => filters.value.to, set: (value) => change({ to: value }) })
const ratingItems = computed(() => [ALL, ...RATINGS].map((value) => ({ value, label: t(`quality.ratings.${value}`) })))
</script>

<template>
  <div class="space-y-3">
    <h3 class="pt-2 font-semibold">{{ t('quality.visitors') }}</h3>
    <p class="text-sm text-muted">{{ t('quality.visitorsHint') }}</p>
    <div class="grid gap-3 sm:grid-cols-3">
      <UFormField :label="t('quality.rating')">
        <USelect v-model="rating" :items="ratingItems" class="w-full pointer-coarse:min-h-11" />
      </UFormField>
      <UFormField :label="t('quality.from')">
        <UInput v-model="from" type="date" :max="to || undefined" class="w-full" />
      </UFormField>
      <UFormField :label="t('quality.to')">
        <UInput v-model="to" type="date" :min="from || undefined" class="w-full" />
      </UFormField>
    </div>
    <p v-if="!questions.length" role="status" class="text-muted">{{ t('quality.noVisitorQuestion') }}</p>
    <ul v-else class="max-h-[min(28rem,60vh)] divide-y divide-default overflow-y-auto pr-2" :aria-label="t('quality.visitors')">
      <li v-for="q in questions" :key="`${q.locale} ${q.collection} ${q.question}`" class="flex flex-wrap items-center gap-2 py-2">
        <div class="min-w-0 flex-1 basis-52">
          <p class="break-words" :lang="q.locale">{{ q.question }}</p>
          <p class="text-sm text-muted">
            {{ formatDate(q.askedAt) }}<template v-if="q.collection !== null"> · {{ categoryLabel(q.collection) }}</template>
          </p>
        </div>
        <UBadge v-if="q.goodRatings" color="success" variant="soft">{{ t('quality.goodRatings', q.goodRatings) }}</UBadge>
        <UBadge v-if="q.badRatings" color="warning" variant="soft">{{ t('quality.badRatings', q.badRatings) }}</UBadge>
        <span v-if="!q.goodRatings && !q.badRatings" class="text-sm text-muted">{{ t('quality.notRated') }}</span>
        <UButton size="sm" color="neutral" variant="outline" :disabled="disabled" @click="emit('follow', q)">{{ t('quality.follow') }}</UButton>
      </li>
    </ul>
    <UButton v-if="hasMore" color="neutral" variant="outline" :loading="loading" @click="emit('more')">{{ t('quality.showMore') }}</UButton>
  </div>
</template>
