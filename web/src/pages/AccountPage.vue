<script setup lang="ts">
import { shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import AutoApproveSetting from '../components/AutoApproveSetting.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import PasswordField from '../components/PasswordField.vue'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import { changePassword, PASSWORD_MIN } from '../services/accounts.ts'

const { t } = useI18n()
const { user } = useSession()
const { pending, errorCode, run } = useAction()
const current = shallowRef('')
const next = shallowRef('')
const saved = shallowRef(false)
watchEffect(() => { document.title = t('account.title') })

async function submit() {
  saved.value = await run(() => changePassword(current.value, next.value))
  if (saved.value) current.value = next.value = ''
}
</script>

<template>
  <div class="mx-auto max-w-sm space-y-4">
    <h1 class="text-2xl font-semibold">{{ t('account.title') }}</h1>
    <p v-if="user" class="text-muted">{{ user.name }} — {{ user.email }} — {{ t(`roles.${user.role}`) }}</p>
    <AutoApproveSetting v-if="user?.role === 'admin'" />
    <h2 class="text-lg font-semibold">{{ t('account.changePassword') }}</h2>
    <p class="text-sm text-muted">{{ t('account.changeHint') }}</p>
    <form class="space-y-4" @submit.prevent="submit">
      <PasswordField v-model="current" :label="t('password.current')" autocomplete="current-password" />
      <PasswordField
        v-model="next" :label="t('password.new')" autocomplete="new-password" :hint="t('password.hint', { min: PASSWORD_MIN })"
      />
      <ErrorAlert v-if="errorCode" :code="errorCode" />
      <UAlert v-if="saved" color="success" variant="soft" role="status" :title="t('account.saved')" />
      <UButton type="submit" :loading="pending">{{ t('password.save') }}</UButton>
    </form>
  </div>
</template>
