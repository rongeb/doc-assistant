<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { DEFAULT_CATEGORY } from '../categories.ts'
import CategoryPicker from '../components/CategoryPicker.vue'
import DocumentTabs from '../components/DocumentTabs.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import PageImportForm from '../components/PageImportForm.vue'
import UploadForm from '../components/UploadForm.vue'
import { useAction } from '../composables/useAction.ts'
import { useCategories } from '../composables/useCategories.ts'
import { useDocumentLists } from '../composables/useDocumentLists.ts'
import { useSession } from '../composables/useSession.ts'
import { importPage, uploadFile, type Destination } from '../services/documents.ts'

const { t } = useI18n()
const route = useRoute()
const router = useRouter()
const { user } = useSession()
const { revisions, documents, loaded, errorCode: listError, reload } = useDocumentLists()
const { names, errorCode: categoryError } = useCategories()
const { pending, errorCode: uploadError, errorParams, run } = useAction()
const category = shallowRef(DEFAULT_CATEGORY)
/** Document que le prochain fichier ou la prochaine page remplacera, demandé dans l'adresse. */
const replaced = computed(() => documents.value.find((d) => d.id === route.query.replace))
const errorCode = computed(() => uploadError.value ?? listError.value ?? categoryError.value)
watchEffect(() => { document.title = t('documents.title') })

const send = (create: (destination: Destination) => Promise<string>) => run(async () => {
  const id = await create(replaced.value ? { documentId: replaced.value.id } : { collection: category.value })
  await router.push(`/documents/${id}`)
})
const cancelReplacement = () => router.replace({ query: { ...route.query, replace: undefined } })
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ t('documents.title') }}</h1>
  <p class="text-muted">{{ t('documents.description') }}</p>
  <div class="flex flex-wrap gap-2">
    <UButton to="/documents/search" color="neutral" variant="outline">{{ t('search.title') }}</UButton>
    <UButton to="/documents/guide" color="neutral" variant="outline">{{ t('guide.title') }}</UButton>
  </div>

  <UAlert v-if="replaced" color="neutral" variant="soft" role="status" :title="t('documents.replacing', { title: replaced.title })">
    <template #description>
      <UButton size="sm" color="neutral" variant="outline" @click="cancelReplacement">{{ t('documents.cancel') }}</UButton>
    </template>
  </UAlert>
  <CategoryPicker v-else v-model="category" :names="names" class="max-w-xs" />
  <UploadForm :pending="pending" @upload="(file) => send((destination) => uploadFile(file, destination))" />
  <PageImportForm :pending="pending" @import="(url) => send((destination) => importPage(url, destination))" />
  <ErrorAlert v-if="errorCode" :code="errorCode" :params="errorParams" />

  <DocumentTabs v-if="loaded" :revisions="revisions" :documents="documents" :is-admin="user?.role === 'admin'" @changed="reload" />
</template>
