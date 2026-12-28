<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

const { alertCount, own, pending } = defineProps<{ alertCount: number; own: boolean; pending: boolean }>()
const emit = defineEmits<{ approve: []; reject: [reason: string] }>()
const { t } = useI18n()
const checked = shallowRef(false)
const reason = shallowRef('')
const canApprove = computed(() => !pending && (alertCount === 0 || checked.value))
</script>

<template>
  <UCard>
    <h2 class="text-lg font-semibold">{{ t('review.decision') }}</h2>
    <p v-if="own" class="text-sm text-muted">{{ t('review.own') }}</p>
    <div class="mt-3 space-y-3">
      <UCheckbox v-if="alertCount" v-model="checked" :label="t('review.accept', alertCount)" />
      <UButton :loading="pending" :disabled="!canApprove" @click="emit('approve')">{{ t('review.approve') }}</UButton>
    </div>
    <form class="mt-6 space-y-3" @submit.prevent="emit('reject', reason.trim())">
      <UFormField :label="t('review.reason')">
        <UTextarea v-model="reason" :rows="2" :maxlength="1000" class="w-full" required />
      </UFormField>
      <UButton type="submit" color="error" variant="outline" :disabled="pending || !reason.trim()">{{ t('review.reject') }}</UButton>
    </form>
  </UCard>
</template>
