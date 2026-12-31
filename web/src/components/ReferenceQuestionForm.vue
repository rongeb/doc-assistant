<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { LOCALES, type Locale } from '../i18n.ts'
import type { PublishedPassage, QuestionFields } from '../services/quality.ts'
import { sameCategory, searchScope } from '../categories.ts'
import CategoryFilter from './CategoryFilter.vue'

const { initial, passages, editing, pending } = defineProps<{
  initial: Readonly<QuestionFields>
  passages: readonly PublishedPassage[]
  editing: boolean
  pending: boolean
}>()
const emit = defineEmits<{ save: [fields: QuestionFields]; cancel: [] }>()
const { t } = useI18n()

const question = shallowRef(initial.question)
const locale = shallowRef<Locale>(initial.locale)
const category = shallowRef(searchScope(initial.collection))
const offTopic = shallowRef(editing && !initial.expectedPassages.length)
const expected = shallowRef<string[]>([...initial.expectedPassages])
const mustContain = shallowRef(initial.mustContain.join('\n'))
const mustNotContain = shallowRef(initial.mustNotContain.join('\n'))

const categories = computed(() => [...new Map(passages.map((p) => [p.collection.toLowerCase(), p.collection])).values()].sort((a, b) => a.localeCompare(b)))
const outsideCategory = (p: PublishedPassage) => category.value !== null && !sameCategory(p.collection, category.value)
// Un passage d'une autre catégorie ne pourrait jamais être trouvé
watch(category, () => {
  const outside = new Set(passages.filter(outsideCategory).flatMap((p) => [p.key, p.documentId]))
  expected.value = expected.value.filter((key) => !outside.has(key))
})

const locales = Object.entries(LOCALES).map(([value, label]) => ({ value: value as Locale, label }))
/** Chaque document, en entier puis section par section ; un passage disparu reste visible pour pouvoir être retiré. */
const items = computed(() => {
  const list: { value: string; label: string; description?: string }[] = []
  let document = ''
  for (const p of passages) {
    if (outsideCategory(p)) continue
    if (p.documentId !== document) list.push({ value: p.documentId, label: t('quality.wholeDocument'), description: p.title })
    document = p.documentId
    list.push({ value: p.key, label: p.heading, description: p.title })
  }
  const known = new Set(list.map((i) => i.value))
  return [...initial.expectedPassages.filter((key) => !known.has(key)).map((key) => ({ value: key, label: t('quality.missingPassage', { key }) })), ...list]
})
const lines = (text: string) => text.split('\n').map((l) => l.trim()).filter(Boolean)
const canSave = computed(() => !pending && question.value.trim().length >= 3 && (offTopic.value || expected.value.length > 0))

function save() {
  if (!canSave.value) return
  emit('save', {
    question: question.value.trim(), locale: locale.value, collection: category.value, expectedPassages: offTopic.value ? [] : expected.value,
    mustContain: lines(mustContain.value), mustNotContain: lines(mustNotContain.value),
  })
}
</script>

<template>
  <form class="space-y-4 rounded-lg border border-default p-4" @submit.prevent="save">
    <h3 class="font-semibold">{{ t(editing ? 'quality.editQuestion' : 'quality.addQuestion') }}</h3>
    <UFormField :label="t('quality.question')" :help="t('quality.questionHint')">
      <UInput v-model="question" class="w-full" :maxlength="500" autocomplete="off" autofocus />
    </UFormField>
    <URadioGroup v-model="locale" :items="locales" :legend="t('quality.locale')" orientation="horizontal" />
    <CategoryFilter v-if="categories.length > 1 || searchScope(initial.collection) !== null" v-model="category" :categories="categories" for-question :help="t('quality.categoryHint')" />
    <UCheckbox v-model="offTopic" :label="t('quality.offTopic')" :description="t('quality.offTopicHint')" />
    <UFormField v-if="!offTopic" :label="t('quality.passages')" :help="t('quality.passagesHint')">
      <USelectMenu
        v-model="expected" :items="items" value-key="value" multiple virtualize class="w-full pointer-coarse:min-h-11"
        :filter-fields="['label', 'description']" :placeholder="t('quality.choosePassage')"
        :ui="{ placeholder: 'text-muted' }"
      />
    </UFormField>
    <div class="grid gap-4 sm:grid-cols-2">
      <UFormField :label="t('quality.mustContain')" :help="t('quality.mustContainHint')">
        <UTextarea v-model="mustContain" :rows="2" class="w-full" />
      </UFormField>
      <UFormField :label="t('quality.mustNotContain')" :help="t('quality.mustNotContainHint')">
        <UTextarea v-model="mustNotContain" :rows="2" class="w-full" />
      </UFormField>
    </div>
    <div class="flex flex-wrap gap-2">
      <UButton type="submit" :disabled="!canSave">{{ t(editing ? 'quality.save' : 'quality.add') }}</UButton>
      <UButton color="neutral" variant="outline" @click="emit('cancel')">{{ t('documents.cancel') }}</UButton>
    </div>
  </form>
</template>
