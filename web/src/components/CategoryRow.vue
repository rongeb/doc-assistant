<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import type { Category } from '../services/categories.ts'

const { category, pending } = defineProps<{ category: Category; pending: boolean }>()
const emit = defineEmits<{ rename: [name: string]; remove: [] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

/** Nouveau nom en cours de saisie ; null : simple affichage. */
const draft = shallowRef<string | null>(null)
function save() {
  const name = draft.value?.trim()
  if (!name) return
  if (name === category.name) draft.value = null
  else emit('rename', name)              // la liste rechargée referme cette saisie ; un refus la garde
}
</script>

<template>
  <li class="flex flex-wrap items-center gap-2 py-3">
    <form v-if="draft !== null" class="flex flex-1 flex-wrap items-end gap-2" @submit.prevent="save">
      <UFormField :label="t('categories.newName', { name: category.name })" class="min-w-0 flex-1 basis-52">
        <UInput v-model="draft" :maxlength="100" autocomplete="off" autofocus required class="w-full" />
      </UFormField>
      <UButton type="submit" :disabled="pending || !draft.trim()">{{ t('categories.save') }}</UButton>
      <UButton color="neutral" variant="outline" @click="draft = null">{{ t('documents.cancel') }}</UButton>
    </form>
    <template v-else>
      <div class="min-w-0 flex-1 basis-52">
        <p class="font-medium break-words">{{ categoryLabel(category.name) }}</p>
        <p class="text-sm text-muted">{{ t('categories.count', category.documentCount) }}</p>
      </div>
      <p v-if="category.isDefault" class="text-sm text-muted">{{ t('categories.default') }}</p>
      <div v-else class="flex gap-1">
        <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="draft = category.name">{{ t('categories.rename') }}</UButton>
        <UButton size="sm" color="error" variant="outline" :disabled="pending" @click="emit('remove')">{{ t('review.delete') }}</UButton>
      </div>
    </template>
  </li>
</template>
