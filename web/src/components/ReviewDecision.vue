<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

const { alertCount, own, pending } = defineProps<{ alertCount: number; own: boolean; pending: boolean }>()
const emit = defineEmits<{ approve: []; reject: [reason: string] }>()
const { t } = useI18n()
const checked = shallowRef(false)
/** Motif du refus en cours de saisie ; null : rien n'est refusé. */
const reason = shallowRef<string | null>(null)
const canApprove = computed(() => !pending && (alertCount === 0 || checked.value))
const reject = () => { if (reason.value?.trim()) emit('reject', reason.value.trim()) }
</script>

<template>
  <!-- reste en bas de l'écran pendant la lecture -->
  <section :aria-label="t('review.decision')" class="sticky bottom-0 z-10 rounded-t-lg border border-default bg-default p-3 shadow-lg">
    <form v-if="reason !== null" class="space-y-2" @submit.prevent="reject">
      <UFormField :label="t('review.reason')">
        <UTextarea v-model="reason" :rows="2" :maxlength="1000" class="w-full" autofocus required />
      </UFormField>
      <div class="flex flex-wrap gap-2">
        <UButton type="submit" color="error" :loading="pending" :disabled="!reason.trim()">{{ t('review.confirmReject') }}</UButton>
        <UButton color="neutral" variant="outline" :disabled="pending" @click="reason = null">{{ t('documents.cancel') }}</UButton>
      </div>
    </form>
    <div v-else class="flex flex-wrap items-center gap-x-4 gap-y-2">
      <UCheckbox v-if="alertCount" v-model="checked" :label="t('review.accept', alertCount)" />
      <div class="flex flex-wrap gap-2">
        <UButton :loading="pending" :disabled="!canApprove" @click="emit('approve')">{{ t('review.approve') }}</UButton>
        <UButton color="error" variant="outline" :disabled="pending" @click="reason = ''">{{ t('review.reject') }}</UButton>
      </div>
      <p v-if="own" class="basis-60 grow text-sm text-muted">{{ t('review.own') }}</p>
    </div>
  </section>
</template>
