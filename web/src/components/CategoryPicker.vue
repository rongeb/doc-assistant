<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useCategoryLabel } from '../composables/useCategoryLabel.ts'

/** Classe un document : toujours une seule catégorie, parmi celles qui existent. */
const { names, help } = defineProps<{ names: readonly string[]; help?: string }>()
const category = defineModel<string>({ required: true })
const { t } = useI18n()
const categoryLabel = useCategoryLabel()

/** Le choix actuel reste visible pendant le chargement de la liste. */
const items = computed(() => [...new Set([...names, category.value])].map((name) => ({ value: name, label: categoryLabel(name) })))
</script>

<template>
  <UFormField :label="t('categories.label')" :help="help">
    <USelect v-model="category" :items="items" class="w-full pointer-coarse:min-h-11" />
  </UFormField>
</template>
