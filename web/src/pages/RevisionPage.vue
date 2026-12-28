<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AlertList from '../components/AlertList.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import ReviewDecision from '../components/ReviewDecision.vue'
import RevisionEditor from '../components/RevisionEditor.vue'
import RevisionHistory from '../components/RevisionHistory.vue'
import StatusBadge from '../components/StatusBadge.vue'
import { useRevision } from '../composables/useRevision.ts'
import { useSession } from '../composables/useSession.ts'
import { useTopics } from '../composables/useTopics.ts'

const { id } = defineProps<{ id: string }>()
const { t } = useI18n()
const router = useRouter()
const { user } = useSession()
const { revision, pending, errorCode, save, submit, approve, reject, remove } = useRevision(id)
// Chargés ici : l'éditeur est recréé à chaque enregistrement
const topics = useTopics()

const editable = computed(() => revision.value?.status === 'draft' || revision.value?.status === 'rejected')
const canDecide = computed(() => user.value?.role === 'admin' && revision.value?.status === 'submitted')
watchEffect(() => { document.title = revision.value?.title ?? t('documents.title') })

/** Rappelle le contrôle qualité, sans rien bloquer, à qui vient de publier. */
const justApproved = shallowRef(false)
const approveThenSuggest = async () => { justApproved.value = await approve() }

async function removeAfterConfirmation() {
  if (confirm(t('review.confirmDelete')) && await remove()) await router.push('/documents')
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

    <div class="grid gap-6" :class="{ 'lg:grid-cols-2': revision.sourceText !== null }">
      <section v-if="revision.sourceText !== null" class="space-y-2">
        <h2 class="text-lg font-semibold">{{ t('review.source') }}</h2>
        <UButton :to="`/api/revisions/${revision.id}/source`" external download variant="link" class="px-0 break-all">
          {{ t('review.download', { name: revision.sourceName }) }}
        </UButton>
        <!-- interpolation : le contenu déposé est échappé, jamais interprété -->
        <div tabindex="0" role="region" :aria-label="t('review.source')" class="max-h-[40rem] overflow-auto rounded-md border border-default p-3 text-sm whitespace-pre-wrap">{{ revision.sourceText }}</div>
      </section>
      <RevisionEditor
        :key="revision.lockVersion" :revision="revision" :topics="topics" :editable="editable" :pending="pending"
        @save="save" @submit="submit" @remove="removeAfterConfirmation"
      />
    </div>
    <ReviewDecision
      v-if="canDecide" :alert-count="revision.alerts.length" :own="revision.authorId === user?.id" :pending="pending"
      @approve="approveThenSuggest" @reject="reject"
    />
  </template>
  <ErrorAlert v-if="errorCode" :code="errorCode" />
  <RevisionHistory v-if="revision" :events="revision.events" />
</template>
