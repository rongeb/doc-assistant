<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTopicLabel } from '../composables/useTopicLabel.ts'
import type { Locale } from '../i18n.ts'
import type { PublishedPassage, QuestionFields, ReferenceQuestion, VisitorQuestion } from '../services/quality.ts'
import ReferenceQuestionForm from './ReferenceQuestionForm.vue'
import ReferenceQuestionList from './ReferenceQuestionList.vue'

const { questions, visitorQuestions, passages, pending, passageLabel } = defineProps<{
  questions: readonly ReferenceQuestion[]
  visitorQuestions: readonly VisitorQuestion[]
  passages: readonly PublishedPassage[]
  pending: boolean
  passageLabel: (key: string) => string
}>()
const emit = defineEmits<{ save: [fields: QuestionFields, id?: string]; remove: [id: string] }>()
const { t, locale } = useI18n<[], Locale>()
const topicLabel = useTopicLabel()

/** Formulaire ouvert : nouvelle question (sans `id`) ou modification. */
const form = shallowRef<{ key: number; id?: string; initial: QuestionFields } | null>(null)
let key = 0

function open(initial: Partial<QuestionFields>, id?: string) {
  form.value = { key: ++key, id, initial: { question: '', locale: locale.value, collection: null, expectedPassages: [], mustContain: [], mustNotContain: [], ...initial } }
}
function remove(q: ReferenceQuestion) {
  if (!confirm(t('quality.confirmDelete'))) return
  if (form.value?.id === q.id) form.value = null
  emit('remove', q.id)
}
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-lg font-semibold">{{ t('quality.references') }}</h2>
    <p class="text-muted">{{ t('quality.referencesHint') }}</p>
    <ReferenceQuestionForm
      v-if="form" :key="form.key" :initial="form.initial" :editing="form.id !== undefined" :passages="passages" :pending="pending"
      @save="(fields) => emit('save', fields, form?.id)" @cancel="form = null"
    />
    <UButton v-else :disabled="pending" variant="outline" @click="open({})">{{ t('quality.addQuestion') }}</UButton>
    <ReferenceQuestionList
      v-if="questions.length" :questions="questions" :pending="pending" :passage-label="passageLabel"
      @edit="(q) => open(q, q.id)" @remove="remove"
    />

    <template v-if="visitorQuestions.length">
      <h3 class="pt-2 font-semibold">{{ t('quality.visitors') }}</h3>
      <p class="text-sm text-muted">{{ t('quality.visitorsHint') }}</p>
      <ul class="divide-y divide-default" :aria-label="t('quality.visitors')">
        <li v-for="v in visitorQuestions" :key="`${v.locale} ${v.collection} ${v.question}`" class="flex flex-wrap items-center gap-2 py-2">
          <p class="min-w-0 flex-1 basis-52 break-words" :lang="v.locale">{{ v.question }}</p>
          <span v-if="v.collection !== null" class="text-sm text-muted">{{ topicLabel(v.collection) }}</span>
          <UBadge v-if="v.badlyRated" color="warning" variant="soft">{{ t('quality.badlyRated') }}</UBadge>
          <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="open({ question: v.question, locale: v.locale, collection: v.collection })">
            {{ t('quality.follow') }}
          </UButton>
        </li>
      </ul>
    </template>
  </section>
</template>
