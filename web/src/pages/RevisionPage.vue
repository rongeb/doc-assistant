<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AlertList from '../components/AlertList.vue'
import ConfirmDeleteDialog from '../components/ConfirmDeleteDialog.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import ReviewDecision from '../components/ReviewDecision.vue'
import RevisionEditor from '../components/RevisionEditor.vue'
import RevisionHistory from '../components/RevisionHistory.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useCategories } from '../composables/useCategories.ts'
import { useRevision } from '../composables/useRevision.ts'
import { useSession } from '../composables/useSession.ts'
import type { Meta } from '../services/documents.ts'

const { id } = defineProps<{ id: string }>()
const { t } = useI18n()
const router = useRouter()
const { user } = useSession()
const { revision, pending, errorCode, save, submit, approve, reject, remove } = useRevision(id)
// Chargées ici : l'éditeur est recréé à chaque enregistrement
const { names, errorCode: categoryError } = useCategories()

const editable = computed(() => revision.value?.status === 'draft' || revision.value?.status === 'rejected')
const canDecide = computed(() => user.value?.role === 'admin' && revision.value?.status === 'submitted')
const own = computed(() => revision.value?.authorId === user.value?.id)
/** Comme sur le serveur : ses propres dépôts, sans rien à vérifier. */
const publishes = computed(() => user.value?.autoApprove === true && own.value && revision.value?.alerts.length === 0)
watchEffect(() => { document.title = revision.value?.title ?? t('documents.title') })

/** Rappelle le contrôle qualité, sans rien bloquer, à qui vient de publier. */
const justApproved = shallowRef(false)
const approveThenSuggest = async () => { justApproved.value = await approve() }
async function submitThenSuggest(meta: Meta, markdown: string) {
  justApproved.value = await submit(meta, markdown) && revision.value?.status === 'approved'
}

const deleting = shallowRef(false)
async function removeThenLeave() {
  if (await remove()) await router.push('/documents')
  // En cas d'échec, l'erreur se lit dans la page
  else deleting.value = false
}
</script>

<template>
  <UButton to="/documents" variant="link" class="px-0">{{ t('review.back') }}</UButton>
  <template v-if="revision">
    <div class="flex flex-wrap items-center gap-2">
      <h1 class="text-2xl font-semibold break-words">{{ revision.title }}</h1>
      <StatusBadge :status="revision.status" />
    </div>
    <UAlert
      v-if="revision.status === 'rejected'" color="error" variant="soft"
      :title="t('review.rejectedBy', { name: revision.reviewerName })" :description="revision.rejectionReason ?? ''"
    />
    <UAlert v-if="justApproved" color="success" variant="soft" role="status" :title="t('quality.published')" :description="t('quality.publishedHint')">
      <template #actions><UButton to="/quality" size="sm" color="neutral" variant="outline">{{ t('quality.goCheck') }}</UButton></template>
    </UAlert>
    <AlertList :alerts="revision.alerts" />

    <RevisionEditor
      :key="revision.lockVersion" :revision="revision" :categories="names" :editable="editable" :publishes="publishes" :pending="pending"
      @save="save" @submit="submitThenSuggest" @remove="deleting = true"
    />
    <RevisionHistory :events="revision.events" />
    <ConfirmDeleteDialog
      v-if="deleting" :title="revision.title" :hint="t('review.deleteHint')" :pending="pending" @confirm="removeThenLeave" @close="deleting = false"
    />
  </template>
  <ErrorAlert v-if="errorCode ?? categoryError" :code="(errorCode ?? categoryError)!" />
  <ReviewDecision
    v-if="revision && canDecide" :alert-count="revision.alerts.length" :own="own" :pending="pending"
    @approve="approveThenSuggest" @reject="reject"
  />
</template>
