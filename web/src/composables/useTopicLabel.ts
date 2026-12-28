import { useI18n } from 'vue-i18n'
import { isUnsorted } from '../topics.ts'

/** Nom affiché d'un thème. */
export function useTopicLabel() {
  const { t } = useI18n()
  return (topic: string) => (isUnsorted(topic) ? t('topics.unsorted') : topic)
}
