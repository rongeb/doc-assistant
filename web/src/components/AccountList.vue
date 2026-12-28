<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useDateFormat } from '../composables/useDateFormat.ts'
import { PROVIDER_NAMES, type Account, type Role } from '../services/accounts.ts'

const { accounts, ownId = undefined, pending } = defineProps<{ accounts: readonly Account[]; ownId?: string; pending: boolean }>()
const emit = defineEmits<{ resend: [account: Account]; update: [account: Account, change: { role?: Role; disabled?: boolean }] }>()
const { t } = useI18n()
const formatDate = useDateFormat()

const methods = (a: Account) => [...(a.hasPassword ? [t('login.password')] : []), ...a.providers.map((p) => PROVIDER_NAMES[p])].join(', ')
</script>

<template>
  <ul class="divide-y divide-default" :aria-label="t('users.title')">
    <li v-for="a in accounts" :key="a.id" class="flex flex-wrap items-center gap-2 py-3">
      <div class="min-w-0 flex-1 basis-60">
        <p class="font-medium break-words">{{ a.name }} <span class="font-normal text-muted">{{ a.email }}</span></p>
        <p class="text-sm text-muted">
          {{ t(`roles.${a.role}`) }} · {{ a.disabled ? t('users.disabled') : methods(a) || t('users.pending') }}
          <template v-if="a.lastLoginAt"> · {{ t('users.lastLogin', { date: formatDate(a.lastLoginAt) }) }}</template>
        </p>
      </div>
      <div v-if="a.id !== ownId" class="flex flex-wrap gap-1">
        <template v-if="!a.disabled">
          <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('resend', a)">{{ t('users.newLink') }}</UButton>
          <UButton
            size="sm" color="neutral" variant="outline" :disabled="pending"
            @click="emit('update', a, { role: a.role === 'admin' ? 'contributor' : 'admin' })"
          >
            {{ t(a.role === 'admin' ? 'users.makeContributor' : 'users.makeAdmin') }}
          </UButton>
        </template>
        <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="emit('update', a, { disabled: !a.disabled })">
          {{ t(a.disabled ? 'users.enable' : 'users.disable') }}
        </UButton>
      </div>
    </li>
  </ul>
</template>
