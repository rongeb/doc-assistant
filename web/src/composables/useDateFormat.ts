import { useI18n } from 'vue-i18n'

export function useDateFormat() {
  const { locale } = useI18n()
  return (iso: string) => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso))
}
