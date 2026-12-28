<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ErrorAlert from '../components/ErrorAlert.vue'
import PasswordField from '../components/PasswordField.vue'
import ProviderButtons from '../components/ProviderButtons.vue'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import { isErrorCode } from '../services/http.ts'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { session, login } = useSession()
const { pending, errorCode, run } = useAction()
const email = shallowRef('')
const password = shallowRef('')

// Retour manqué de Google ou Microsoft
const externalError = computed(() => (isErrorCode(route.query.error) ? route.query.error : null))
const shownError = computed(() => errorCode.value ?? externalError.value)
watchEffect(() => { document.title = t('login.title') })

/** Uniquement vers une page réservée de ce site : cette adresse peut avoir été écrite par n'importe qui. */
function destination(): string {
  const { redirect } = route.query
  const target = typeof redirect === 'string' ? router.resolve(redirect) : null
  return target?.meta.roles ? target.fullPath : '/documents'
}

const submit = () => run(async () => {
  await login(email.value, password.value)
  await router.push(destination())
})
</script>

<template>
  <div class="mx-auto max-w-sm space-y-4">
    <h1 class="text-2xl font-semibold">{{ t('login.title') }}</h1>
    <ErrorAlert v-if="shownError" :code="shownError" />
    <UAlert v-else-if="route.query.ready" color="success" variant="soft" role="status" :title="t('login.ready')" />

    <form class="space-y-4" @submit.prevent="submit">
      <UFormField :label="t('login.email')">
        <UInput v-model="email" type="email" autocomplete="username" size="lg" class="w-full" required />
      </UFormField>
      <PasswordField v-model="password" :label="t('login.password')" autocomplete="current-password" />
      <UButton type="submit" size="lg" block :loading="pending">{{ t('login.submit') }}</UButton>
    </form>
    <UButton v-if="session?.passwordReset" to="/forgot-password" variant="link" class="px-0">{{ t('login.forgot') }}</UButton>
    <p v-else class="text-sm text-muted">{{ t('login.forgotAskAdmin') }}</p>

    <template v-if="session?.providers.length">
      <USeparator :label="t('login.or')" />
      <ProviderButtons :providers="session.providers" />
    </template>
  </div>
</template>
