<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_TEXT_LENGTH } from '../document-limits.ts'
import { toForm, toMeta } from '../revision-fields.ts'
import type { Meta, Revision } from '../services/documents.ts'
import ErrorAlert from './ErrorAlert.vue'
import MarkdownPanel from './MarkdownPanel.vue'
import RevisionFields from './RevisionFields.vue'
import SourcePanel from './SourcePanel.vue'

const { revision, categories, editable, publishes, pending } = defineProps<{
  revision: Revision
  categories: readonly string[]
  editable: boolean
  /** Soumettre suffit à publier : l'approbation automatique s'applique. */
  publishes: boolean
  pending: boolean
}>()
const emit = defineEmits<{
  save: [meta: Meta, markdown: string]
  submit: [meta: Meta, markdown: string]
  remove: []
}>()
const { t } = useI18n()

// Copie modifiable : le parent recrée ce composant à chaque nouvel état de la version
const form = shallowRef(toForm(revision.meta))
const markdown = shallowRef(revision.markdown)
const length = computed(() => markdown.value.trim().length)
const sendable = computed(() => length.value > 0 && length.value <= MAX_TEXT_LENGTH)
const submit = () => { if (sendable.value) emit('submit', toMeta(form.value), markdown.value) }
</script>

<template>
  <form class="space-y-4" @submit.prevent="submit">
    <RevisionFields v-model="form" :categories="categories" :editable="editable" />
    <div class="grid gap-4" :class="{ 'lg:grid-cols-2': revision.sourceText !== null }">
      <SourcePanel
        v-if="revision.sourceText !== null" :text="revision.sourceText" :file-name="revision.sourceName" :href="`/api/revisions/${revision.id}/source`"
      />
      <MarkdownPanel v-model="markdown" :editable="editable" />
    </div>
    <div v-if="editable" class="sticky bottom-0 z-10 flex flex-wrap gap-2 rounded-t-lg border border-default bg-default p-3 shadow-lg">
      <ErrorAlert v-if="length > MAX_TEXT_LENGTH" code="TEXT_TOO_LONG" :params="{ length, max: MAX_TEXT_LENGTH }" class="basis-full" />
      <UButton type="submit" :loading="pending" :disabled="!sendable">{{ t(publishes ? 'review.submitAndPublish' : 'review.submit') }}</UButton>
      <UButton color="neutral" variant="outline" :disabled="pending || !sendable" @click="emit('save', toMeta(form), markdown)">{{ t('review.save') }}</UButton>
      <UButton color="error" variant="ghost" :disabled="pending" @click="emit('remove')">{{ t('review.delete') }}</UButton>
    </div>
  </form>
</template>
