<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Locale } from '../i18n.ts'
import type { PublishedPassage, QuestionFields, ReferenceQuestion } from '../services/quality.ts'
import ReferenceQuestionForm from './ReferenceQuestionForm.vue'
import ReferenceQuestionList from './ReferenceQuestionList.vue'

const { questions, passages, pending, passageLabel } = defineProps<{
  questions: readonly ReferenceQuestion[]
  passages: readonly PublishedPassage[]
  pending: boolean
  passageLabel: (key: string) => string
}>()
defineSlots<{ default?(props: { open: (initial: Partial<QuestionFields>) => void }): unknown }>()
const emit = defineEmits<{ save: [fields: QuestionFields, id?: string]; remove: [id: string] }>()
const { t, locale } = useI18n<[], Locale>()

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

    <!-- de quoi en proposer d'autres : `open` remplit le formulaire -->
    <slot :open="open" />
  </section>
</template>
