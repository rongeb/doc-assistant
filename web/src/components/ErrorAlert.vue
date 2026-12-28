<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ErrorCode } from '../services/http.ts'

const { code } = defineProps<{ code: ErrorCode }>()
const { t } = useI18n()
</script>

<template>
  <UAlert color="error" variant="soft" role="alert" :title="t(`errors.${code}`)" />
</template>
