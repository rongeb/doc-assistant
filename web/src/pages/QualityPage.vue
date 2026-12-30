<script setup lang="ts">
import { shallowRef, useTemplateRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import ErrorAlert from '../components/ErrorAlert.vue'
import QualityGuide from '../components/QualityGuide.vue'
import QualityHistory from '../components/QualityHistory.vue'
import QualityLauncher from '../components/QualityLauncher.vue'
import QualityReport from '../components/QualityReport.vue'
import ReferenceQuestions from '../components/ReferenceQuestions.vue'
import VisitorQuestions from '../components/VisitorQuestions.vue'
import { useQualityChecks } from '../composables/useQualityChecks.ts'
import { useReferenceQuestions } from '../composables/useReferenceQuestions.ts'
import { useVisitorQuestions } from '../composables/useVisitorQuestions.ts'
import type { Mode, QuestionFields, VisitorQuestionFilters } from '../services/quality.ts'

const { t } = useI18n()
const { checks, report, current, pending: checking, errorCode: checkError, start, stop, open } = useQualityChecks()
const { questions, passages, pending: saving, errorCode: saveError, passageLabel, save, remove } = useReferenceQuestions()
const filters = shallowRef<VisitorQuestionFilters>({ rating: null, from: '', to: '' })
const { questions: visitorQuestions, hasMore, loading, errorCode: visitorError, refresh, showMore } = useVisitorQuestions(filters)
const formKey = shallowRef(0)
const reportSection = useTemplateRef('reportSection')
watchEffect(() => { document.title = t('quality.title') })

/** Le formulaire ne se ferme qu'une fois la question enregistrée : un refus garde la saisie. */
async function store(fields: QuestionFields, id?: string) {
  if (!await save(fields, id)) return
  formKey.value++
  refresh()          // une question suivie quitte la liste des visiteurs
}
async function discard(id: string) {
  if (await remove(id)) refresh()
}
async function launch(mode: Mode) {
  if (await start(mode)) reportSection.value?.scrollIntoView({ block: 'nearest' })
}
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ t('quality.title') }}</h1>

  <QualityLauncher :questions="questions" :disabled="checking || saving || !!current" @start="launch" />
  <ErrorAlert v-if="checkError" :code="checkError" />
  <p class="text-muted">{{ t('quality.description') }}</p>
  <QualityGuide />
  <div v-if="report" ref="reportSection">
    <QualityReport :check="report" :pending="checking" :passage-label="passageLabel" @stop="stop(report.id)" />
  </div>

  <ErrorAlert v-if="saveError" :code="saveError" />
  <ReferenceQuestions
    :key="formKey" v-slot="{ open: fill }" :questions="questions" :passages="passages" :pending="saving"
    :passage-label="passageLabel" @save="store" @remove="discard"
  >
    <ErrorAlert v-if="visitorError" :code="visitorError" />
    <VisitorQuestions
      v-if="visitorQuestions" v-model:filters="filters" :questions="visitorQuestions" :has-more="hasMore" :loading="loading" :disabled="saving"
      @follow="({ question, locale, collection }) => fill({ question, locale, collection })" @more="showMore"
    />
  </ReferenceQuestions>
  <QualityHistory v-if="checks.length" :checks="checks" :open-id="report?.id" :pending="checking" @open="open" />
</template>
