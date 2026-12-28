import { computed, onMounted, onScopeDispose, readonly, shallowRef } from 'vue'
import * as api from '../services/quality.ts'
import { useAction } from './useAction.ts'

const REFRESH_MS = 1500

/** Lance les contrôles, suit celui en cours et ouvre les rapports passés. */
export function useQualityChecks() {
  const checks = shallowRef<api.CheckSummary[]>([])
  const report = shallowRef<api.Check | null>(null)
  const loaded = shallowRef(false)
  const { pending, errorCode, run } = useAction()
  const current = computed(() => checks.value.find((c) => c.status === 'running'))
  let selected: string | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let disposed = false

  async function refresh() {
    const list = await api.fetchChecks()
    const wanted = selected ??= list[0]?.id
    const opened = wanted === undefined ? null : await api.fetchCheck(wanted)
    if (disposed) return
    checks.value = list
    if (wanted === selected) report.value = opened       // sinon un autre rapport a été demandé entre-temps
    schedule()
  }

  function schedule() {
    clearTimeout(timer)
    if (!current.value || disposed) return
    // une coupure passagère ne doit pas figer l'avancement : on réessaie
    timer = setTimeout(() => { refresh().catch(schedule) }, REFRESH_MS)
  }

  const open = (id: string) => run(async () => {
    selected = id
    await refresh()
  })
  onMounted(async () => { loaded.value = await run(refresh) })
  onScopeDispose(() => {
    disposed = true
    clearTimeout(timer)
  })

  return {
    checks: readonly(checks) as Readonly<typeof checks>, report: readonly(report) as Readonly<typeof report>,
    loaded: readonly(loaded), current, pending, errorCode, open,
    start: (mode: api.Mode) => run(async () => {
      selected = await api.startCheck(mode)
      await refresh()
    }),
    stop: (id: string) => run(async () => {
      await api.stopCheck(id)
      await refresh()
    }),
  }
}
