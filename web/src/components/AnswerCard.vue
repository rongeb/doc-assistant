<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import type { Source } from '../services/api.ts'

const { answer, sources, category = null } = defineProps<{ answer: string; sources: readonly Source[]; category?: string | null }>()
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

// [ref:E1] est un repère technique : on affiche [E1], comme dans la liste des sources
const text = computed(() => answer.replace(/\[ref:\s*(E\d+)\s*\]/g, '[$1]'))
const cited = computed(() => sources.filter((s) => text.value.includes(`[${s.id}]`)))
</script>

<template>
  <UCard>
    <p v-if="category !== null" class="mb-2 text-sm text-muted">{{ t('categories.searched', { category: categoryLabel(category) }) }}</p>
    <!-- interpolation : le texte du modèle est échappé, jamais interprété comme du HTML -->
    <p class="whitespace-pre-wrap">{{ text }}</p>

    <template v-if="cited.length || $slots.default" #footer>
      <ul v-if="cited.length" class="space-y-1 text-sm" :aria-label="t('assistant.sources')">
        <li v-for="s in cited" :key="s.id">
          <ULink v-if="s.url" :to="s.url" target="_blank" class="underline">[{{ s.id }}] {{ s.title }}</ULink>
          <span v-else>[{{ s.id }}] {{ s.title }}</span>
          <span class="text-muted"> — {{ s.document }}</span>
        </li>
      </ul>
      <slot />
    </template>
  </UCard>
</template>
