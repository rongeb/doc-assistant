import assert from 'node:assert/strict'
import { glob, readFile } from 'node:fs/promises'
import { it } from 'node:test'
import { MAX_TEXT_LENGTH } from '../src/ingestion/errors.ts'
import { LOCALES } from '../src/locales.ts'
import * as web from '../web/src/document-limits.ts'

type Tree = { [key: string]: string | Tree }

/** « clé {variables} » de chaque texte. */
const signature = (tree: Tree, prefix = ''): string[] => Object.entries(tree).flatMap(([key, value]) =>
  typeof value === 'string'
    ? `${prefix}${key} ${[...new Set(value.match(/\{\w+\}/g))].sort().join('')} ${value.split(' | ').length}`
    : signature(value, `${prefix}${key}.`))

it('chaque langue a les mêmes textes, les mêmes variables et les mêmes pluriels', async () => {
  const [reference, ...others] = await Promise.all(LOCALES.map(async (l) =>
    signature(JSON.parse(await readFile(`web/src/locales/${l}.json`, 'utf8'))).sort()))
  assert.ok(reference!.length > 30)
  for (const other of others) assert.deepEqual(other, reference)
})

it('chaque refus du serveur a son texte dans l\'interface', async () => {
  // Impossibles depuis l'interface, qui les évite ou affiche alors un message général
  const internal = ['BAD_ORIGIN', 'NO_FILE', 'UNKNOWN_EXCHANGE', 'UNKNOWN_PROVIDER']
  const codes: string[] = []
  for await (const file of glob('src/**/*.ts')) {
    codes.push(...[...(await readFile(file, 'utf8')).matchAll(/createError\('([A-Z_]+)'/g)].map((m) => m[1]!))
  }
  assert.ok(codes.length > 20)
  const { errors } = JSON.parse(await readFile('web/src/locales/en.json', 'utf8'))
  assert.deepEqual(codes.filter((code) => !(code in errors) && !internal.includes(code)), [])
})

it('l\'interface annonce la limite de texte que le serveur applique', () => {
  assert.equal(web.MAX_TEXT_LENGTH, MAX_TEXT_LENGTH)
})
