import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { after, describe, it } from 'node:test'
import { createProcessor } from '../src/ingestion/processor.ts'
import { createExcel, createPdf, createTrap, createWord } from './helpers/files.ts'

const PAGE = Buffer.from('<h1>Aide</h1><p>Ouvert 6 jours.</p>')

describe('worker', () => {
  const processor = createProcessor({ timeoutMs: 20_000 })
  after(() => processor.close())

  it('convertit chaque format', async () => {
    const word = createWord('<w:p><w:r><w:t>Ouvert 6 jours.</w:t></w:r></w:p>')
    const files: [string, Buffer, RegExp][] = [
      ['aide.html', PAGE, /^## Aide\n\nOuvert 6 jours\.$/],
      ['aide.docx', word, /^Ouvert 6 jours\.$/],
      ['aide.xlsx', createExcel([['Jour', 'Prix'], ['Lundi', 5]]), /\| Lundi \| 5 \|/],
      ['aide.pdf', createPdf(['2.1 Horaires', 'Ouvert 6 jours.']), /^### 2\.1 Horaires\n\nOuvert 6 jours\.$/],
    ]
    await Promise.all(files.map(async ([name, content, expected]) => {
      const { markdown, meta, alerts } = await processor.convertFile(content, name)
      assert.match(markdown, expected, name)
      assert.equal(meta.id, 'aide')
      assert.ok(Array.isArray(alerts))
    }))
  })

  it('convertit une page et découpe un document', async () => {
    const { markdown, meta } = await processor.convertPage(PAGE.toString(), 'https://exemple.fr/aide')
    assert.equal(meta.public_url, 'https://exemple.fr/aide')
    assert.deepEqual((await processor.chunk(markdown, meta)).map((c) => c.content), ['Aide > Aide\n\nOuvert 6 jours.'])
  })

  it('garde le code de chaque erreur, et continue après un fichier abîmé', async () => {
    await assert.rejects(processor.convertFile(Buffer.from('abîmé'), 'a.docx'), { code: 'UNREADABLE_FILE', statusCode: 422 })
    await assert.rejects(processor.convertFile(Buffer.from('<p></p>'), 'a.html'), { code: 'EMPTY_FILE', statusCode: 422 })
    await assert.rejects(processor.convertFile(createPdf([]), 'a.pdf'), { code: 'SCANNED_PDF', statusCode: 422 })
    assert.ok(await processor.convertFile(PAGE, 'aide.html'))
  })
})

describe('limites', () => {
  it('arrête un document trop long, sans pénaliser celui qui attend derrière lui', async (t) => {
    const failures: unknown[] = []
    const processor = createProcessor({ timeoutMs: 1000, workers: 1, onFailure: (err) => failures.push(err) })
    t.after(() => processor.close())
    const [trapped, next] = await Promise.allSettled([
      processor.convertFile(createTrap(), 'piege.html'), processor.convertFile(PAGE, 'aide.html'),
    ])
    assert.equal(trapped.status === 'rejected' && trapped.reason.code, 'TOO_COMPLEX')
    assert.equal(next.status, 'fulfilled')
    assert.equal(failures.length, 1, 'le détail va dans les journaux')
  })

  it('arrête aussi un découpage trop long', async (t) => {
    const processor = createProcessor({ timeoutMs: 300 })
    t.after(() => processor.close())
    await assert.rejects(processor.chunk('a'.repeat(1_500_000), { title: 'T' }), { code: 'TOO_COMPLEX' })
  })

  it('un document trop gourmand en mémoire n\'arrête que son worker', async (t) => {
    const processor = createProcessor({ timeoutMs: 30_000, memoryMb: 100 })
    t.after(() => processor.close())
    await assert.rejects(processor.convertFile(Buffer.from('<p>a</p>'.repeat(300_000)), 'a.html'), { code: 'TOO_COMPLEX' })
    assert.ok(await processor.convertFile(PAGE, 'aide.html'))
  })

  it('refuse un document de plus quand la file est pleine', async (t) => {
    const processor = createProcessor({ timeoutMs: 1000, workers: 1, maxWaiting: 1 })
    t.after(() => processor.close())
    const [first, second, third] = await Promise.allSettled(Array.from({ length: 3 }, () => processor.convertFile(PAGE, 'a.html')))
    assert.deepEqual([first!.status, second!.status], ['fulfilled', 'fulfilled'])
    assert.equal(third!.status === 'rejected' && third!.reason.code, 'SERVER_BUSY')
  })

  it('ne transmet aucun secret du serveur au processus de conversion', async (t) => {
    process.env.SECRET_DE_TEST = 'x'
    t.after(() => { delete process.env.SECRET_DE_TEST })
    const fork = t.mock.method(childProcess, 'fork')
    syncBuiltinESMExports()
    t.after(() => { fork.mock.restore(); syncBuiltinESMExports() })
    const processor = createProcessor({ timeoutMs: 20_000 })
    t.after(() => processor.close())
    await processor.convertFile(PAGE, 'aide.html')
    const { env } = fork.mock.calls[0]!.arguments[1] as unknown as { env: object }
    assert.deepEqual(Object.keys(env).filter((name) => name !== 'SystemRoot'), [])
  })

  it('garde un processus prêt, et le relance après un document arrêté ou un arrêt extérieur', async (t) => {
    const fork = t.mock.method(childProcess, 'fork')
    syncBuiltinESMExports()
    t.after(() => { fork.mock.restore(); syncBuiltinESMExports() })
    const processor = createProcessor({ timeoutMs: 1000, workers: 1 })
    t.after(() => processor.close())
    await processor.warmUp()
    await processor.convertFile(PAGE, 'aide.html')
    assert.equal(fork.mock.callCount(), 1, 'le même processus sert')

    await assert.rejects(processor.convertFile(createTrap(), 'piege.html'), { code: 'TOO_COMPLEX' })
    assert.equal(fork.mock.callCount(), 2, 'relancé sans attendre un document')
    await processor.convertFile(PAGE, 'aide.html')

    const child = fork.mock.calls.at(-1)!.result!
    const stopped = new Promise((resolve) => { child.once('exit', resolve) })
    child.kill('SIGKILL')
    await stopped
    assert.ok(await processor.convertFile(PAGE, 'aide.html'))
  })

  it('s\'arrête sans attendre le document en cours', async () => {
    const processor = createProcessor({ timeoutMs: 30_000 })
    await processor.convertFile(PAGE, 'aide.html')          // processus démarré
    const running = assert.rejects(processor.convertFile(createTrap(), 'a.html'))
    await new Promise((resolve) => { setTimeout(resolve, 100) })
    const last = assert.rejects(processor.convertFile(PAGE, 'aide.html'))
    await processor.close()
    await Promise.all([running, last])
    await assert.rejects(processor.convertFile(PAGE, 'aide.html'), /closed/)
  })
})
