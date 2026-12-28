<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

const { pending } = defineProps<{ pending: boolean }>()
const emit = defineEmits<{ import: [url: string] }>()
const { t } = useI18n()
const url = shallowRef('')
</script>

<template>
  <form class="space-y-4" @submit.prevent="emit('import', url.trim())">
    <UFormField :label="t('pageImport.url')" :help="t('pageImport.hint')">
      <UInput v-model="url" type="url" class="w-full" placeholder="https://" autocomplete="off" required />
    </UFormField>
    <UButton type="submit" variant="outline" :loading="pending" :disabled="!url.trim()">{{ t('pageImport.send') }}</UButton>
  </form>
</template>
