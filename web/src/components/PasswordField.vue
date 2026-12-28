<script setup lang="ts">
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'

const { label, autocomplete, hint = undefined } = defineProps<{
  label: string
  autocomplete: 'current-password' | 'new-password'
  hint?: string
}>()
const password = defineModel<string>({ required: true })
const { t } = useI18n()
const visible = shallowRef(false)
</script>

<template>
  <UFormField :label="label" :help="hint">
    <div class="flex gap-2">
      <UInput
        v-model="password" :type="visible ? 'text' : 'password'" :autocomplete="autocomplete"
        :maxlength="128" size="lg" class="flex-1" required
      />
      <UButton color="neutral" variant="ghost" :aria-pressed="visible" @click="visible = !visible">
        {{ visible ? t('password.hide') : t('password.show') }}
      </UButton>
    </div>
  </UFormField>
</template>
