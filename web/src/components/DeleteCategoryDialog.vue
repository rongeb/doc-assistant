<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import type { Category } from '../services/categories.ts'
import type { ErrorCode } from '../services/http.ts'
import ErrorAlert from './ErrorAlert.vue'

const { category, others, pending, errorCode } = defineProps<{
  category: Category
  /** Où ranger ses documents ; la catégorie de départ est proposée d'abord. */
  others: readonly Category[]
  pending: boolean
  errorCode: ErrorCode | null
}>()
const emit = defineEmits<{ confirm: [moveTo: string]; close: [] }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

const moveTo = shallowRef((others.find((c) => c.isDefault) ?? others[0])?.id)
const items = computed(() => others.map((c) => ({ value: c.id, label: categoryLabel(c.name) })))
</script>

<template>
  <UModal :open="true" :title="t('categories.deleteTitle', { name: category.name })" :description="t('categories.deleteHint')" @update:open="emit('close')">
    <template #body>
      <UFormField :label="t('categories.moveTo')">
        <USelect v-model="moveTo" :items="items" class="w-full pointer-coarse:min-h-11" />
      </UFormField>
      <ErrorAlert v-if="errorCode" :code="errorCode" class="mt-3" />
    </template>
    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton color="error" :loading="pending" :disabled="!moveTo" @click="moveTo && emit('confirm', moveTo)">{{ t('categories.confirmDelete') }}</UButton>
        <UButton color="neutral" variant="ghost" :disabled="pending" @click="emit('close')">{{ t('documents.cancel') }}</UButton>
      </div>
    </template>
  </UModal>
</template>
