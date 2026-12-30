<script setup lang="ts">
import { useI18n } from 'vue-i18n'

/** Demande confirmation avant une suppression définitive. */
const { title, hint, pending = false } = defineProps<{
  title: string
  /** Ce qui disparaît, et ce qui reste. */
  hint: string
  pending?: boolean
}>()
const emit = defineEmits<{ confirm: []; close: [] }>()
const { t } = useI18n()
</script>

<template>
  <UModal :open="true" :title="t('deletion.title', { title })" :description="t('deletion.irreversible')" @update:open="emit('close')">
    <template #body><p class="text-sm">{{ hint }}</p></template>
    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton color="error" :loading="pending" @click="emit('confirm')">{{ t('deletion.confirm') }}</UButton>
        <UButton color="neutral" variant="ghost" :disabled="pending" @click="emit('close')">{{ t('documents.cancel') }}</UButton>
      </div>
    </template>
  </UModal>
</template>
