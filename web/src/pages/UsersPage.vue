<script setup lang="ts">
import { onMounted, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import AccountForm from '../components/AccountForm.vue'
import AccountList from '../components/AccountList.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import InvitationNotice from '../components/InvitationNotice.vue'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import type { Locale } from '../i18n.ts'
import { createAccount, createLink, fetchAccounts, updateAccount, type Account, type Role } from '../services/accounts.ts'

const { t, locale } = useI18n<[], Locale>()
const { user } = useSession()
const { pending, errorCode, run } = useAction()
const accounts = shallowRef<Account[]>([])
const invitation = shallowRef<{ email: string; link: string | null } | null>(null)
const formKey = shallowRef(0)
watchEffect(() => { document.title = t('users.title') })

const reload = async () => { accounts.value = await fetchAccounts() }
onMounted(() => run(reload))

const create = (account: { email: string; name: string; role: Role }) => run(async () => {
  invitation.value = null
  const link = await createAccount({ ...account, locale: locale.value })
  invitation.value = { email: account.email, link }
  formKey.value++                       // vide le formulaire
  await reload()
})
const resend = (account: Account) => run(async () => {
  invitation.value = { email: account.email, link: await createLink(account.id, locale.value) }
})
const update = (account: Account, change: { role?: Role; disabled?: boolean }) => run(async () => {
  await updateAccount(account.id, change)
  await reload()
})
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ t('users.title') }}</h1>
  <AccountForm :key="formKey" :pending="pending" @create="create" />
  <ErrorAlert v-if="errorCode" :code="errorCode" />
  <InvitationNotice v-if="invitation" :email="invitation.email" :link="invitation.link" />

  <AccountList :accounts="accounts" :own-id="user?.id" :pending="pending" @resend="resend" @update="update" />
</template>
