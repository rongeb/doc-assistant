<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import ErrorAlert from './ErrorAlert.vue'

const { t } = useI18n()
const { user, setAutoApprove } = useSession()
const { pending, errorCode, run } = useAction()
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-lg font-semibold">{{ t('account.approval') }}</h2>
    <USwitch
      :model-value="user?.autoApprove ?? false" :disabled="pending" :label="t('account.autoApprove')" :description="t('account.autoApproveHint')"
      @update:model-value="(enabled: boolean) => run(() => setAutoApprove(enabled))"
    />
    <ErrorAlert v-if="errorCode" :code="errorCode" />
  </section>
</template>
