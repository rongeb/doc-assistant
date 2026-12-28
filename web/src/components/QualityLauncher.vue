<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Mode, ReferenceQuestion } from '../services/quality.ts'

const { questions, disabled } = defineProps<{ questions: readonly ReferenceQuestion[]; disabled: boolean }>()
const emit = defineEmits<{ start: [mode: Mode] }>()
const { t } = useI18n()
/** Une question hors sujet ne se vérifie qu'avec une réponse rédigée. */
const counts = computed(() => ({ search: questions.filter((q) => q.expectedPassages.length).length, full: questions.length }))
</script>

<template>
  <section class="space-y-3">
    <h2 class="text-lg font-semibold">{{ t('quality.launch') }}</h2>
    <p v-if="!questions.length" class="text-muted">{{ t('quality.addFirst') }}</p>
    <div class="grid gap-3 sm:grid-cols-2">
      <UCard v-for="mode in (['search', 'full'] as const)" :key="mode">
        <h3 class="font-medium">{{ t(`quality.modes.${mode}.name`) }}</h3>
        <p class="mt-1 text-sm text-muted">{{ t(`quality.modes.${mode}.text`) }}</p>
        <p class="mt-1 text-sm">{{ t(`quality.modes.${mode}.cost`, counts[mode]) }}</p>
        <UButton
          class="mt-3" :variant="mode === 'search' ? 'solid' : 'outline'" :disabled="disabled || !counts[mode]"
          @click="emit('start', mode)"
        >
          {{ t(`quality.modes.${mode}.start`) }}
        </UButton>
      </UCard>
    </div>
  </section>
</template>
