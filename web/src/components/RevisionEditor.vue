<script setup lang="ts">
import { reactive, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Meta, Revision } from '../services/documents.ts'

const { revision, topics, editable, pending } = defineProps<{
  revision: Revision
  /** Thèmes existants, proposés à la saisie. */
  topics: readonly string[]
  editable: boolean
  pending: boolean
}>()
const emit = defineEmits<{
  save: [meta: Meta, markdown: string]
  submit: [meta: Meta, markdown: string]
  remove: []
}>()
const { t } = useI18n()

// Copie modifiable : le parent recrée ce composant à chaque nouvel état de la version
const { meta } = revision
const markdown = shallowRef(revision.markdown)
const form = reactive({
  title: meta.title, collection: meta.collection, document_type: meta.document_type,
  tags: meta.tags.join(', '), synonyms: meta.synonyms.join(', '), related_references: meta.related_references.join(', '),
  doc_version: meta.doc_version ?? '', effective_date: meta.effective_date ?? '', expiry_date: meta.expiry_date ?? '',
  public_url: meta.public_url ?? '',
})
const FIELDS = [
  { name: 'title', required: true }, { name: 'collection', required: true }, { name: 'document_type', required: true },
  { name: 'doc_version' }, { name: 'effective_date', type: 'date' }, { name: 'expiry_date', type: 'date' },
  { name: 'tags', list: true }, { name: 'synonyms', list: true }, { name: 'related_references', list: true },
  { name: 'public_url', type: 'url' },
] as const satisfies readonly { name: keyof typeof form; type?: string; required?: boolean; list?: boolean }[]

const toList = (text: string) => text.split(',').map((s) => s.trim()).filter(Boolean)
const optional = (text: string) => text.trim() || undefined
const read = (): Meta => ({
  title: form.title.trim(), collection: form.collection.trim(), document_type: form.document_type.trim(),
  tags: toList(form.tags), synonyms: toList(form.synonyms), related_references: toList(form.related_references),
  doc_version: optional(form.doc_version), effective_date: optional(form.effective_date),
  expiry_date: optional(form.expiry_date), public_url: optional(form.public_url),
})
</script>

<template>
  <form class="space-y-4" @submit.prevent="emit('submit', read(), markdown)">
    <div class="grid gap-3 sm:grid-cols-2">
      <UFormField
        v-for="f in FIELDS" :key="f.name" :label="t(`fields.${f.name}`)" :help="'list' in f ? t('fields.listHint') : f.name === 'collection' ? t('topics.hint') : undefined"
      >
        <!-- texte libre ; les thèmes existants sont tous proposés, quoi qu'on ait déjà écrit -->
        <UInputMenu
          v-if="f.name === 'collection' && editable" v-model="form.collection" mode="autocomplete" :items="[...topics]" ignore-filter
          open-on-focus required class="w-full"
        />
        <UInput
          v-else v-model="form[f.name]" :type="'type' in f ? f.type : 'text'" :required="'required' in f"
          :readonly="!editable" class="w-full"
        />
      </UFormField>
    </div>
    <UFormField :label="t('review.converted')">
      <UTextarea v-model="markdown" :rows="22" :readonly="!editable" class="w-full font-mono" required />
    </UFormField>
    <div v-if="editable" class="flex flex-wrap gap-2">
      <UButton type="submit" :loading="pending">{{ t('review.submit') }}</UButton>
      <UButton color="neutral" variant="outline" :disabled="pending" @click="emit('save', read(), markdown)">{{ t('review.save') }}</UButton>
      <UButton color="error" variant="ghost" :disabled="pending" @click="emit('remove')">{{ t('review.delete') }}</UButton>
    </div>
  </form>
</template>
