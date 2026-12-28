<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { sendFeedback, type Rating } from '../services/api.ts'

const { exchangeId } = defineProps<{ exchangeId: string }>()
const { t } = useI18n()
const status = shallowRef<'idle' | 'sending' | 'sent' | 'failed'>('idle')

async function rate(value: Rating) {
  status.value = 'sending'
  try {
    await sendFeedback(exchangeId, value)
    status.value = 'sent'
  } catch {
    status.value = 'failed'
  }
}
</script>

<template>
  <div class="mt-3 flex flex-wrap items-center gap-2 text-sm" role="status">
    <span v-if="status === 'sent'">{{ t('feedback.thanks') }}</span>
    <template v-else>
      <span>{{ t('feedback.question') }}</span>
      <UButton
        size="sm" variant="outline" class="justify-center"
        :disabled="status === 'sending'" @click="rate(1)"
      >
        {{ t('feedback.yes') }}
      </UButton>
      <UButton
        size="sm" variant="outline" class="justify-center"
        :disabled="status === 'sending'" @click="rate(-1)"
      >
        {{ t('feedback.no') }}
      </UButton>
      <span v-if="status === 'failed'" class="text-error">{{ t('feedback.failed') }}</span>
    </template>
  </div>
</template>
