<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Role } from '../services/accounts.ts'

const { pending } = defineProps<{ pending: boolean }>()
const emit = defineEmits<{ create: [account: { email: string; name: string; role: Role }] }>()
const { t } = useI18n()
const email = shallowRef('')
const name = shallowRef('')
const role = shallowRef<Role>('contributor')
const roles = computed(() => (['contributor', 'admin'] as const).map((value) => ({ value, label: t(`roles.${value}`) })))
</script>

<template>
  <form class="grid gap-4 sm:grid-cols-2" @submit.prevent="emit('create', { email, name, role })">
    <UFormField :label="t('users.name')"><UInput v-model="name" class="w-full" autocomplete="off" required /></UFormField>
    <UFormField :label="t('login.email')"><UInput v-model="email" type="email" class="w-full" autocomplete="off" required /></UFormField>
    <URadioGroup v-model="role" :items="roles" :legend="t('users.role')" orientation="horizontal" />
    <div class="self-end"><UButton type="submit" :loading="pending">{{ t('users.invite') }}</UButton></div>
  </form>
</template>
