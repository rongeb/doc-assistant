<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const { pending, suggestions } = defineProps<{ pending: boolean; suggestions: readonly string[] }>()
const emit = defineEmits<{ send: [question: string] }>()
const question = defineModel<string>({ required: true })
const { t } = useI18n()

const canSend = computed(() => !pending && question.value.trim().length >= 3)

function send() {
  if (canSend.value) emit('send', question.value.trim())
}

function choose(suggestion: string) {
  question.value = suggestion
  // le modèle ne change qu'au prochain rendu du parent : on envoie la suggestion elle-même
  emit('send', suggestion)
}
</script>

<template>
  <div v-if="suggestions.length" class="flex flex-wrap gap-2">
    <UButton
      v-for="s in suggestions" :key="s" variant="soft" size="sm" :disabled="pending"
      @click="choose(s)"
    >
      {{ s }}
    </UButton>
  </div>

  <form class="flex gap-2" @submit.prevent="send">
    <UInput
      v-model="question" class="flex-1" size="lg" :maxlength="500"
      :aria-label="t('assistant.question')" :placeholder="t('assistant.question')"
    />
    <UButton type="submit" size="lg" :loading="pending" :disabled="!canSend">{{ t('assistant.send') }}</UButton>
  </form>
</template>
