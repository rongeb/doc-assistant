// Mesure la recherche puis les réponses sur eval/questions.jsonl (à défaut, l'exemple fourni).
// Même contrôle que l'écran « Contrôle qualité », pour une ligne de commande ou une intégration continue.
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import pg from 'pg'
import { loadAssistant } from '../src/assistant.ts'
import { loadConfig } from '../src/config.ts'
import { DEFAULT_LOCALE, type Locale } from '../src/locales.ts'
import { evaluateQuestion, type Problem, type Result } from '../src/quality/evaluate.ts'
import { createServices } from '../src/services/index.ts'

interface Case {
  id: string
  locale?: Locale                      // anglais par défaut
  question: string
  collection?: string                 // thème choisi ; tous par défaut
  expected_sections: string[]         // '<document_id>#<section>' ; vide = question hors sujet
  must_contain: string[]
  must_not_contain: string[]
}

// Sous ces seuils, le script échoue (utilisable en CI)
const RECALL_THRESHOLD = 0.9
const FORBIDDEN_THRESHOLD = 1

const config = loadConfig()
const assistant = await loadAssistant(config.ASSISTANT_CONFIG)
const services = createServices(config, (e) => console.warn('Reranker:', e))
const db = new pg.Pool({ connectionString: config.DATABASE_URL })

const file = existsSync('eval/questions.jsonl') ? 'eval/questions.jsonl' : 'eval/questions.example.jsonl'
const cases = (await readFile(file, 'utf8')).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Case)
const results: Result[] = []
try {
  for (const c of cases) {
    results.push(await evaluateQuestion({ db, services, assistant }, {
      id: c.id, locale: c.locale ?? DEFAULT_LOCALE, question: c.question, collection: c.collection ?? null, expectedPassages: c.expected_sections,
      mustContain: c.must_contain, mustNotContain: c.must_not_contain,
    }, 'full'))
  }
} finally {
  await db.end()
}

const inScope = results.filter((r) => r.expectedPassages.length)
const without = (list: Result[], ...codes: Problem['code'][]) => list.filter((r) => !r.problems.some((p) => codes.includes(p.code))).length
const ratio = (n: number, total: number) => (total ? n / total : 1)
const pct = (n: number, total: number) => `${(ratio(n, total) * 100).toFixed(1)} %`
const recall = without(inScope, 'gone', 'notFound', 'rankedTooLow', 'belowThreshold')
const withoutForbidden = without(results, 'forbiddenWords')
console.table({
  'Expected passage given to the model': pct(recall, inScope.length),
  [`Expected passage in the ${assistant.search.candidates} candidates`]: pct(inScope.filter((r) => r.rank).length, inScope.length),
  'Mean reciprocal rank': ratio(inScope.reduce((sum, r) => sum + (r.rank ? 1 / r.rank : 0), 0), inScope.length).toFixed(3),
  'Required elements present': pct(without(results, 'missingWords', 'refused', 'answeredOffTopic'), results.length),
  'No forbidden element': pct(withoutForbidden, results.length),
  'Valid citations': pct(without(results, 'inventedSource'), results.length),
})
const failures = results.filter((r) => r.problems.length)
if (failures.length) {
  await writeFile('eval/failures.json', JSON.stringify(failures, null, 2))
  console.log(`${failures.length} failure(s) detailed in eval/failures.json`)
}
process.exitCode = ratio(recall, inScope.length) >= RECALL_THRESHOLD && ratio(withoutForbidden, results.length) >= FORBIDDEN_THRESHOLD ? 0 : 1
