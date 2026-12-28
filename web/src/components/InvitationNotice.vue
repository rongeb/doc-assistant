<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { useI18n } from 'vue-i18n'

/** `link` est null quand il est parti par e-mail. */
const { email, link } = defineProps<{ email: string; link: string | null }>()
const { t } = useI18n()
const linkField = useTemplateRef<HTMLElement>('linkField')

async function copy(link: string) {
  try {
    await navigator.clipboard.writeText(link)
  } catch {
    if (linkField.value) getSelection()?.selectAllChildren(linkField.value)      // presse-papiers refusé : on sélectionne
  }
}
</script>

<template>
  <UAlert
    color="success" variant="soft" role="status"
    :title="t(link ? 'users.linkReady' : 'users.linkSent', { email })"
  >
    <template v-if="link" #description>
      <p>{{ t('users.linkHint') }}</p>
      <p ref="linkField" class="my-2 break-all font-mono">{{ link }}</p>
      <UButton size="sm" color="neutral" variant="outline" @click="copy(link)">{{ t('users.copy') }}</UButton>
    </template>
  </UAlert>
</template>
