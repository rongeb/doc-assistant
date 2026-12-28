<script setup lang="ts">
import { shallowRef, watch, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import ErrorAlert from '../components/ErrorAlert.vue'
import PasswordField from '../components/PasswordField.vue'
import ProviderButtons from '../components/ProviderButtons.vue'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import { PASSWORD_MIN, readLink, setPassword } from '../services/accounts.ts'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { session, load } = useSession()
const { errorCode: linkError, run: runLink } = useAction()
const { pending, errorCode, run } = useAction()

const token = shallowRef('')
const link = shallowRef<{ email: string; purpose: 'invitation' | 'reset' } | null>(null)
const password = shallowRef('')
watchEffect(() => { document.title = t('activate.title') })

// Un second lien ouvert dans le même onglet ne change que la fin de l'adresse : la page n'est pas rechargée
watch(() => route.hash, (hash, previous) => {
  if (!hash && previous) return               // effacé par nous
  token.value = hash.slice(1)
  link.value = null
  void runLink(async () => {
    await router.replace({ hash: '' })        // le jeton ne reste ni affiché ni dans l'historique
    const [found] = await Promise.all([readLink(token.value), load()])
    link.value = found
  })
}, { immediate: true })

const submit = () => run(async () => {
  await setPassword(token.value, password.value)
  await router.push({ path: '/login', query: { ready: '1' } })
})
</script>

<template>
  <div class="mx-auto max-w-sm space-y-4">
    <h1 class="text-2xl font-semibold">{{ t('activate.title') }}</h1>
    <ErrorAlert v-if="linkError" :code="linkError" />
    <template v-if="link">
      <form class="space-y-4" @submit.prevent="submit">
        <!-- le gestionnaire de mots de passe sait ainsi à quel compte l'associer -->
        <UFormField :label="t('login.email')">
          <UInput :model-value="link.email" type="email" autocomplete="username" size="lg" class="w-full" readonly />
        </UFormField>
        <PasswordField
          v-model="password" :label="t('password.new')" autocomplete="new-password"
          :hint="t('password.hint', { min: PASSWORD_MIN })"
        />
        <ErrorAlert v-if="errorCode" :code="errorCode" />
        <UButton type="submit" size="lg" block :loading="pending">{{ t('password.save') }}</UButton>
      </form>
      <template v-if="link.purpose === 'invitation' && session?.providers.length">
        <USeparator :label="t('login.or')" />
        <ProviderButtons :providers="session.providers" :token="token" />
      </template>
    </template>
  </div>
</template>
