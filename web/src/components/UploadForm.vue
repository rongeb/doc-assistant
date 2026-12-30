<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { MAX_FILE_SIZE, MAX_TEXT_LENGTH } from '../document-limits.ts'
import ErrorAlert from './ErrorAlert.vue'

const { pending } = defineProps<{ pending: boolean }>()
const emit = defineEmits<{ upload: [file: File] }>()
const { t, n } = useI18n()
const file = shallowRef<File | null>(null)
const tooLarge = computed(() => file.value !== null && file.value.size > MAX_FILE_SIZE)
const send = () => { if (file.value && !tooLarge.value) emit('upload', file.value) }
</script>

<template>
  <form class="space-y-4" @submit.prevent="send">
    <UFileUpload
      v-model="file" layout="list" accept=".docx,.xlsx,.xls,.pdf,.html,.md" class="min-h-32 w-full"
      :label="t('upload.file')"
    >
      <template #description>
        <p>{{ t('upload.formats') }}</p>
        <p>{{ t('upload.length', { max: n(MAX_TEXT_LENGTH) }) }}</p>
        <ul class="mt-2 inline-block list-disc space-y-1 pl-5 text-left">
          <li>{{ t('upload.tips.subject') }}</li>
          <li>{{ t('upload.tips.scan') }}</li>
        </ul>
      </template>
    </UFileUpload>
    <ErrorAlert v-if="tooLarge" code="FILE_TOO_LARGE" />
    <UButton type="submit" :loading="pending" :disabled="!file || tooLarge">{{ t('upload.send') }}</UButton>
  </form>
</template>
