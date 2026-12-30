<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import type { RevisionForm } from '../revision-fields.ts'
import CategoryPicker from './CategoryPicker.vue'

const MORE = [
  { name: 'document_type', hint: 'typeHint' }, { name: 'doc_version' }, { name: 'effective_date', type: 'date' }, { name: 'expiry_date', type: 'date' },
  { name: 'tags', hint: 'listHint' }, { name: 'synonyms', hint: 'listHint' }, { name: 'related_references', hint: 'listHint' },
  { name: 'public_url', type: 'url' },
] as const satisfies readonly { name: keyof RevisionForm; type?: string; hint?: string }[]

const { categories, editable } = defineProps<{ categories: readonly string[]; editable: boolean }>()
const form = defineModel<RevisionForm>({ required: true })
const { t } = useI18n()
const categoryLabel = useCategoryLabel()
const more = useTemplateRef('more')

const set = (name: keyof RevisionForm, value: string) => { form.value = { ...form.value, [name]: value } }
/** Un champ replié bloquerait l'envoi sans que rien ne le montre. */
const reveal = () => { more.value!.open = true }
</script>

<template>
  <div class="space-y-3">
    <div class="grid gap-3 sm:grid-cols-2">
      <UFormField :label="t('fields.title')">
        <UInput :model-value="form.title" required :readonly="!editable" class="w-full" @update:model-value="(v: string) => set('title', v)" />
      </UFormField>
      <CategoryPicker v-if="editable" :model-value="form.collection" :names="categories" @update:model-value="(v) => set('collection', v)" />
      <UFormField v-else :label="t('categories.label')">
        <UInput :model-value="categoryLabel(form.collection)" readonly class="w-full" />
      </UFormField>
    </div>
    <details ref="more" class="rounded-lg border border-default p-3" @invalid.capture="reveal">
      <summary class="cursor-pointer font-medium pointer-coarse:py-2">{{ t('review.more') }}</summary>
      <div class="mt-3 grid gap-3 sm:grid-cols-2">
        <UFormField v-for="f in MORE" :key="f.name" :label="t(`fields.${f.name}`)" :help="'hint' in f ? t(`fields.${f.hint}`) : undefined">
          <UInput
            :model-value="form[f.name]" :type="'type' in f ? f.type : 'text'" :readonly="!editable" class="w-full"
            @update:model-value="(v: string) => set(f.name, v)"
          />
        </UFormField>
      </div>
    </details>
  </div>
</template>
