<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { RevisionStatus } from '../services/documents.ts'

const { status } = defineProps<{ status: RevisionStatus }>()
const { t } = useI18n()
const COLORS = {
  draft: 'neutral', submitted: 'warning', rejected: 'error', approved: 'success', superseded: 'neutral', archived: 'neutral',
} as const satisfies Record<RevisionStatus, string>
</script>

<template>
  <UBadge :color="COLORS[status]" variant="soft">{{ t(`status.${status}`) }}</UBadge>
</template>
