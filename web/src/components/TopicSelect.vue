<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useTopicLabel } from '../composables/useTopicLabel.ts'
import { sameTopic } from '../topics.ts'

const { topics, help } = defineProps<{ topics: readonly string[]; help?: string }>()
/** Null : tous les thèmes. */
const topic = defineModel<string | null>({ required: true })
const { t } = useI18n()
const topicLabel = useTopicLabel()

/** Un thème qui n'a plus de document reste visible tant qu'il est choisi. */
const choices = computed(() => {
  const chosen = topic.value
  return [null, ...topics, ...(chosen !== null && !topics.some((name) => sameTopic(name, chosen)) ? [chosen] : [])]
})
// Le menu refuse une valeur vide : on lui donne la place de chaque choix
const items = computed(() => choices.value.map((name, value) => ({ value, label: name === null ? t('topics.all') : topicLabel(name) })))
const position = computed({
  get: () => choices.value.findIndex((name) => name === topic.value || (name !== null && topic.value !== null && sameTopic(name, topic.value))),
  set: (value) => { topic.value = choices.value[value] ?? null },
})
</script>

<template>
  <UFormField :label="t('topics.label')" :help="help">
    <USelect v-model="position" :items="items" class="w-full max-w-xs pointer-coarse:min-h-11" />
  </UFormField>
</template>
