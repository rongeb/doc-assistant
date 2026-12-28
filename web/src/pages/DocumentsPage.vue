<script setup lang="ts">
import { computed, onMounted, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import ErrorAlert from '../components/ErrorAlert.vue'
import PageImportForm from '../components/PageImportForm.vue'
import PublishedList from '../components/PublishedList.vue'
import RevisionList from '../components/RevisionList.vue'
import UploadForm from '../components/UploadForm.vue'
import { useAction } from '../composables/useAction.ts'
import { useSession } from '../composables/useSession.ts'
import {
  archiveDocument, copyDocument, fetchDocuments, fetchRevisions, importPage, uploadFile, type PublishedDocument, type RevisionSummary,
} from '../services/documents.ts'

const { t } = useI18n()
const router = useRouter()
const { user } = useSession()
const { pending, errorCode, run } = useAction()
const revisions = shallowRef<RevisionSummary[]>([])
const documents = shallowRef<PublishedDocument[]>([])
/** Document que le prochain fichier ou la prochaine page remplacera. */
const replaced = shallowRef<PublishedDocument | null>(null)

const isAdmin = computed(() => user.value?.role === 'admin')
const toReview = computed(() => revisions.value.filter((r) => r.status === 'submitted'))
const others = computed(() => (isAdmin.value ? revisions.value.filter((r) => r.status !== 'submitted') : revisions.value))
watchEffect(() => { document.title = t('documents.title') })

async function reload() {
  [revisions.value, documents.value] = await Promise.all([fetchRevisions(), fetchDocuments()])
}
onMounted(() => run(reload))

const upload = (file: File) => run(async () => { await router.push(`/documents/${await uploadFile(file, replaced.value?.id)}`) })
const importFrom = (url: string) => run(async () => { await router.push(`/documents/${await importPage(url, replaced.value?.id)}`) })
const edit = (d: PublishedDocument) => run(async () => { await router.push(`/documents/${await copyDocument(d.id)}`) })
const archive = (d: PublishedDocument, archived: boolean) => run(async () => {
  await archiveDocument(d.id, archived)
  await reload()
})
function replace(d: PublishedDocument) {
  replaced.value = d
  scrollTo({ top: 0 })
}
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ t('documents.title') }}</h1>
  <p class="text-muted">{{ t('documents.description') }}</p>
  <UAlert v-if="replaced" color="neutral" variant="soft" role="status" :title="t('documents.replacing', { title: replaced.title })">
    <template #description>
      <UButton size="sm" color="neutral" variant="outline" @click="replaced = null">{{ t('documents.cancel') }}</UButton>
    </template>
  </UAlert>
  <UploadForm :pending="pending" @upload="upload" />
  <PageImportForm :pending="pending" @import="importFrom" />
  <ErrorAlert v-if="errorCode" :code="errorCode" />

  <RevisionList v-if="isAdmin" :title="t('documents.toReview')" :revisions="toReview" />
  <RevisionList :title="t(isAdmin ? 'documents.others' : 'documents.mine')" :revisions="others" />
  <PublishedList
    :documents="documents" :can-archive="isAdmin" :pending="pending"
    @edit="edit" @replace="replace" @archive="archive"
  />
</template>
