import { computed, onMounted, readonly, shallowRef } from 'vue'
import * as api from '../services/quality.ts'
import { useAction } from './useAction.ts'

/** Questions de référence, avec de quoi en ajouter : passages publiés et questions des visiteurs. */
export function useReferenceQuestions() {
  const questions = shallowRef<api.ReferenceQuestion[]>([])
  const visitorQuestions = shallowRef<api.VisitorQuestion[]>([])
  const passages = shallowRef<api.PublishedPassage[]>([])
  const { pending, errorCode, run } = useAction()

  async function reload() {
    [questions.value, visitorQuestions.value] = await Promise.all([api.fetchQuestions(), api.fetchVisitorQuestions()])
  }
  onMounted(() => run(async () => {
    const [, published] = await Promise.all([reload(), api.fetchPassages()])
    passages.value = published
  }))

  const labels = computed(() => new Map(passages.value.flatMap((p) => [
    [p.documentId, p.title], [p.key, `${p.title} — ${p.heading}`],
  ] as const)))

  return {
    questions: readonly(questions) as Readonly<typeof questions>,
    visitorQuestions: readonly(visitorQuestions) as Readonly<typeof visitorQuestions>,
    passages: readonly(passages) as Readonly<typeof passages>,
    pending, errorCode,
    /** Un passage qui n'est plus publié garde son identifiant. */
    passageLabel: (key: string) => labels.value.get(key) ?? key,
    save: (fields: api.QuestionFields, id?: string) => run(async () => {
      await api.saveQuestion(fields, id)
      await reload()
    }),
    remove: (id: string) => run(async () => {
      await api.deleteQuestion(id)
      await reload()
    }),
  }
}
