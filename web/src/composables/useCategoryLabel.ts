import { useI18n } from 'vue-i18n'
import { DEFAULT_CATEGORY, sameCategory } from '../categories.ts'

/** Nom affiché d'une catégorie. */
export function useCategoryLabel() {
  const { t } = useI18n()
  return (category: string) => (sameCategory(category, DEFAULT_CATEGORY) ? t('categories.general') : category)
}
