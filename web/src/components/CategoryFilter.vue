<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'
import { sameCategory } from '../categories.ts'

const { categories, help } = defineProps<{ categories: readonly string[]; help?: string }>()
/** Null : toutes les catégories. */
const category = defineModel<string | null>({ required: true })
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

/** Une catégorie qui n'a plus de document reste visible tant qu'elle est choisie. */
const choices = computed(() => {
  const chosen = category.value
  return [null, ...categories, ...(chosen !== null && !categories.some((name) => sameCategory(name, chosen)) ? [chosen] : [])]
})
// Le menu refuse une valeur vide : on lui donne la place de chaque choix
const items = computed(() => choices.value.map((name, value) => ({ value, label: name === null ? t('categories.all') : categoryLabel(name) })))
const position = computed({
  get: () => choices.value.findIndex((name) => name === category.value || (name !== null && category.value !== null && sameCategory(name, category.value))),
  set: (value) => { category.value = choices.value[value] ?? null },
})
</script>

<template>
  <UFormField :label="t('categories.label')" :help="help">
    <USelect v-model="position" :items="items" class="w-full max-w-xs pointer-coarse:min-h-11" />
  </UFormField>
</template>
