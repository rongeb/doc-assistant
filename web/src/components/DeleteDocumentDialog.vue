<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ErrorCode } from '../services/http.ts'
import ErrorAlert from './ErrorAlert.vue'

const { title, versionCount, canArchive, pending, errorCode } = defineProps<{
  title: string
  versionCount: number
  /** Encore en service : l'archivage suffit peut-être. */
  canArchive: boolean
  pending: boolean
  errorCode: ErrorCode | null
}>()
const emit = defineEmits<{ confirm: []; archive: []; close: [] }>()
const { t } = useI18n()
</script>

<template>
  <UModal :open="true" :title="t('deletion.title', { title })" :description="t('deletion.irreversible')" @update:open="emit('close')">
    <template #body>
      <ul class="list-disc space-y-1 pl-5 text-sm">
        <li>{{ versionCount ? t('deletion.versions', versionCount) : t('deletion.document') }}</li>
        <li>{{ t('deletion.answers') }}</li>
        <li v-if="canArchive">{{ t('deletion.archiveInstead') }}</li>
      </ul>
      <ErrorAlert v-if="errorCode" :code="errorCode" class="mt-3" />
    </template>
    <template #footer>
      <div class="flex flex-wrap gap-2">
        <UButton color="error" :loading="pending" @click="emit('confirm')">{{ t('deletion.confirm') }}</UButton>
        <UButton v-if="canArchive" color="neutral" variant="outline" :disabled="pending" @click="emit('archive')">{{ t('documents.archive') }}</UButton>
        <UButton color="neutral" variant="ghost" :disabled="pending" @click="emit('close')">{{ t('documents.cancel') }}</UButton>
      </div>
    </template>
  </UModal>
</template>
