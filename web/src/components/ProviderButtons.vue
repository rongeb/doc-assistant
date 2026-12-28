<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { PROVIDER_NAMES, goToProvider, type Provider } from '../services/accounts.ts'
import { useAction } from '../composables/useAction.ts'
import ErrorAlert from './ErrorAlert.vue'

const { providers, token = undefined } = defineProps<{ providers: readonly Provider[]; token?: string }>()
const { t } = useI18n()
const { pending, errorCode, run } = useAction()
</script>

<template>
  <div class="space-y-2">
    <UButton
      v-for="p in providers" :key="p" block size="lg" color="neutral" variant="outline" :disabled="pending"
      @click="run(() => goToProvider(p, token))"
    >
      {{ t('login.with', { provider: PROVIDER_NAMES[p] }) }}
    </UButton>
    <ErrorAlert v-if="errorCode" :code="errorCode" />
  </div>
</template>
