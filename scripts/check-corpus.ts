// Contrôle tous les documents ; code de sortie 1 au moindre blocage (utilisable en CI).
import { checkStructure, canApprove } from '../src/ingestion/checks.ts'
import { walkCorpus } from '../src/ingestion/corpus.ts'

let total = 0
let blocked = 0
for await (const entry of walkCorpus()) {
  total++
  if ('error' in entry) {
    blocked++
    console.error(`BLOCKED  ${entry.path}: ${entry.error}`)
    continue
  }
  const { meta, markdown } = entry.document
  const alerts = checkStructure(markdown)
  const isBlocked = meta.status === 'approved' && !canApprove(alerts, meta.accepted_alerts)
  if (isBlocked) blocked++
  if (alerts.length) console.warn(`${isBlocked ? 'BLOCKED ' : 'WARNING '} ${entry.path}\n  - ${alerts.map((a) => a.message).join('\n  - ')}`)
}
console.log(`${total} document(s), ${blocked} blocked`)
process.exitCode = blocked ? 1 : 0
