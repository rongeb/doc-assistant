<script setup lang="ts">
import { renderMarkdown } from '../markdown.ts'

const { markdown } = defineProps<{ markdown: string }>()
const Content = () => renderMarkdown(markdown)
</script>

<template>
  <div class="space-y-3 text-base/7 break-words"><Content /></div>
</template>
