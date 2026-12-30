<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ErrorCode, ErrorParams } from '../services/http.ts'

const { code, params = {} } = defineProps<{ code: ErrorCode; params?: ErrorParams }>()
const { t, n } = useI18n()
/** « 500 000 » ou « 500,000 » selon la langue. */
const numbers = computed(() => Object.fromEntries(Object.entries(params).map(([name, value]) => [name, n(value)])))
</script>

<template>
  <UAlert color="error" variant="soft" role="alert" :title="t(`errors.${code}`, numbers)" />
</template>
