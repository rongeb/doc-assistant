<script setup lang="ts">
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import { archiveDocument, copyDocument, deleteDocument } from '../services/documents.ts'
import DeleteDocumentDialog from './DeleteDocumentDialog.vue'
import ErrorAlert from './ErrorAlert.vue'

/** Ce que l'on peut faire d'un document publié ou archivé, selon son rôle. */
const { documentId, title, archived, versionCount } = defineProps<{ documentId: string; title: string; archived: boolean; versionCount: number }>()
const emit = defineEmits<{ changed: [] }>()
const { t } = useI18n()
const router = useRouter()
const { user } = useSession()
const { pending, errorCode, errorParams, run } = useAction()
const deleting = shallowRef(false)
const isAdmin = computed(() => user.value?.role === 'admin')

const edit = () => run(async () => { await router.push(`/documents/${await copyDocument(documentId)}`) })
const replace = () => router.push({ path: '/documents', query: { replace: documentId } })
async function apply(action: () => Promise<void>) {
  if (!await run(action)) return
  deleting.value = false
  emit('changed')
}
const setArchived = (value: boolean) => apply(() => archiveDocument(documentId, value))
const remove = () => apply(() => deleteDocument(documentId))
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap gap-1">
      <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="edit">{{ t('documents.edit') }}</UButton>
      <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="replace">{{ t('documents.replace') }}</UButton>
      <template v-if="isAdmin">
        <UButton size="sm" color="neutral" variant="outline" :disabled="pending" @click="setArchived(!archived)">
          {{ t(archived ? 'documents.restore' : 'documents.archive') }}
        </UButton>
        <UButton size="sm" color="error" variant="outline" :disabled="pending" @click="deleting = true">{{ t('review.delete') }}</UButton>
      </template>
    </div>
    <ErrorAlert v-if="errorCode && !deleting" :code="errorCode" :params="errorParams" />
    <DeleteDocumentDialog
      v-if="deleting" :title="title" :version-count="versionCount" :can-archive="!archived" :pending="pending" :error-code="errorCode"
      @confirm="remove" @archive="setArchived(true)" @close="deleting = false"
    />
  </div>
</template>
