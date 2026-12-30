<script setup lang="ts">
import { onMounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import ErrorAlert from './ErrorAlert.vue'
import LanguageSwitcher from './LanguageSwitcher.vue'

const { t } = useI18n()
const router = useRouter()
const { user, load, logout } = useSession()
const { errorCode, run } = useAction()

onMounted(load)

const signOut = () => run(async () => {
  await logout()
  await router.push('/')
})
</script>

<template>
  <header class="mb-2 flex flex-wrap items-center justify-end gap-1">
    <nav :aria-label="t('nav.label')" class="flex flex-wrap items-center gap-1">
      <template v-if="user">
        <UButton to="/" size="sm" color="neutral" variant="ghost">{{ t('nav.assistant') }}</UButton>
        <UButton to="/documents" size="sm" color="neutral" variant="ghost">{{ t('nav.documents') }}</UButton>
        <template v-if="user.role === 'admin'">
          <UButton to="/categories" size="sm" color="neutral" variant="ghost">{{ t('nav.categories') }}</UButton>
          <UButton to="/quality" size="sm" color="neutral" variant="ghost">{{ t('nav.quality') }}</UButton>
          <UButton to="/users" size="sm" color="neutral" variant="ghost">{{ t('nav.users') }}</UButton>
        </template>
        <UButton to="/account" size="sm" color="neutral" variant="ghost">{{ t('nav.account') }}</UButton>
        <UButton size="sm" color="neutral" variant="ghost" @click="signOut">{{ t('nav.signOut') }}</UButton>
      </template>
      <UButton v-else to="/login" size="sm" color="neutral" variant="ghost">{{ t('nav.signIn') }}</UButton>
    </nav>
    <div class="flex items-center gap-1">
      <!-- le choix est retenu par Nuxt UI ; « Système » suit le réglage de l'appareil -->
      <UColorModeSelect :aria-label="t('theme.label')" size="sm" color="neutral" variant="ghost" class="w-32 pointer-coarse:min-h-11" />
      <LanguageSwitcher />
    </div>
    <!-- déconnexion manquée : la session est toujours ouverte, il faut le savoir -->
    <ErrorAlert v-if="errorCode" :code="errorCode" />
  </header>
</template>
