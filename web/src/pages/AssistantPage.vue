<script setup lang="ts">
import { computed, shallowRef, watchEffect } from 'vue'
import { useI18n } from 'vue-i18n'
import AnswerCard from '../components/AnswerCard.vue'
import AnswerFeedback from '../components/AnswerFeedback.vue'
import ErrorAlert from '../components/ErrorAlert.vue'
import QuestionForm from '../components/QuestionForm.vue'
import TopicSelect from '../components/TopicSelect.vue'
import { useAssistantInfo } from '../composables/useAssistantInfo.ts'
import { useChosenTopic } from '../composables/useChosenTopic.ts'
import { useQuestion } from '../composables/useQuestion.ts'
import { useTopics } from '../composables/useTopics.ts'
import type { Locale } from '../i18n.ts'

const { t, locale } = useI18n<[], Locale>()
const question = shallowRef('')
const info = useAssistantInfo(locale)
const topics = useTopics()
const topic = useChosenTopic(topics)
const { answer, topic: askedTopic, sources, exchangeId, errorCode, pending, ask } = useQuestion(locale)

const name = computed(() => info.value?.name ?? t('assistant.defaultName'))
watchEffect(() => { document.title = name.value })
</script>

<template>
  <h1 class="text-2xl font-semibold">{{ name }}</h1>
  <p v-if="info?.description" class="text-muted">{{ info.description }}</p>

  <TopicSelect v-if="topics.length > 1" v-model="topic" :topics="topics" />
  <QuestionForm v-model="question" :pending="pending" :suggestions="info?.suggestions ?? []" @send="(q) => ask(q, topic)" />

  <ErrorAlert v-if="errorCode" :code="errorCode" />

  <AnswerCard v-if="answer" :answer="answer" :sources="sources" :topic="askedTopic">
    <AnswerFeedback v-if="exchangeId" :key="exchangeId" :exchange-id="exchangeId" />
  </AnswerCard>

  <!-- lecteurs d'écran : la réponse est annoncée une fois complète, pas mot à mot -->
  <p class="sr-only" aria-live="polite">{{ pending ? '' : answer }}</p>

  <UButton v-if="info?.contact" variant="link" class="px-0" :to="info.contact.url" external>
    {{ info.contact.label }}
  </UButton>
</template>
