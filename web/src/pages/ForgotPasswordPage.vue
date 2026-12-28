<script setup lang="ts">
import { shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import ErrorAlert from '../components/ErrorAlert.vue'
import { useAction } from '../composables/useAction.ts'
import type { Locale } from '../i18n.ts'
import { requestReset } from '../services/accounts.ts'

const { t, locale } = useI18n<[], Locale>()
const { pending, errorCode, run } = useAction()
const email = shallowRef('')
const sent = shallowRef(false)
watchEffect(() => { document.title = t('forgot.title') })

const submit = async () => { sent.value = await run(() => requestReset(email.value, locale.value)) }
</script>

<template>
  <div class="mx-auto max-w-sm space-y-4">
    <h1 class="text-2xl font-semibold">{{ t('forgot.title') }}</h1>
    <UAlert v-if="sent" color="success" variant="soft" role="status" :title="t('forgot.sent')" />
    <form v-else class="space-y-4" @submit.prevent="submit">
      <p class="text-muted">{{ t('forgot.description') }}</p>
      <UFormField :label="t('login.email')">
        <UInput v-model="email" type="email" autocomplete="username" size="lg" class="w-full" required />
      </UFormField>
      <ErrorAlert v-if="errorCode" :code="errorCode" />
      <UButton type="submit" size="lg" block :loading="pending">{{ t('forgot.submit') }}</UButton>
    </form>
  </div>
</template>
