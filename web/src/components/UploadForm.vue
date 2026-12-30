<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

const { pending } = defineProps<{ pending: boolean }>()
const emit = defineEmits<{ upload: [file: File] }>()
const { t } = useI18n()
const file = shallowRef<File | null>(null)
</script>

<template>
  <form class="space-y-4" @submit.prevent="file && emit('upload', file)">
    <UFileUpload
      v-model="file" layout="list" accept=".docx,.xlsx,.xls,.pdf,.html" class="min-h-32 w-full"
      :label="t('upload.file')"
    >
      <template #description>
        <p>{{ t('upload.formats') }}</p>
        <ul class="mt-2 inline-block list-disc space-y-1 pl-5 text-left">
          <li>{{ t('upload.tips.subject') }}</li>
          <li>{{ t('upload.tips.scan') }}</li>
        </ul>
      </template>
    </UFileUpload>
    <UButton type="submit" :loading="pending" :disabled="!file">{{ t('upload.send') }}</UButton>
  </form>
</template>
