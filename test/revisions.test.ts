import assert from 'node:assert/strict'
import { after, before, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { MAX_TEXT_LENGTH } from '../src/ingestion/errors.ts'
import { hybridSearch } from '../src/search/hybrid.ts'
import { createBrowser, createTestApp, createUser, type Browser } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { createExcel } from './helpers/files.ts'
import { DIMENSIONS, fakeServices } from './helpers/services.ts'

let database: Awaited<ReturnType<typeof createDatabase>>
let db: Pool
let app: FastifyInstance
let author: Browser, other: Browser, admin: Browser
const { services } = fakeServices()
const { embedBatch } = services.embeddings

before(async () => {
  database = await createDatabase(DIMENSIONS)
  db = database.db
  app = await createTestApp(db, { services })
  await Promise.all([createUser(db, 'author@x.test'), createUser(db, 'other@x.test'), createUser(db, 'admin@x.test', 'admin')]);
  [author, other, admin] = [createBrowser(app), createBrowser(app), createBrowser(app)]
  await Promise.all([author.login('author@x.test'), other.login('other@x.test'), admin.login('admin@x.test')])
})
after(async () => { await app.close(); await database.close() })

async function upload(browser: Browser, name: string, content: string | Buffer, query = '') {
  const body = new FormData()
  body.append('file', new Blob([new Uint8Array(Buffer.from(content))]), name)
  return browser.send('POST', `/api/revisions${query}`, body as never)
}
const html = (text: string) => `<main><h1>Animaux</h1><p>${text}</p></main>`
const read = async (id: string, browser = admin) => (await browser.send('GET', `/api/revisions/${id}`)).json()
async function act(browser: Browser, id: string, action: string, extra = {}) {
  const { lockVersion } = await read(id)
  return browser.send('POST', `/api/revisions/${id}/${action}`, { lockVersion, ...extra })
}
const found = async (question: string) => (await hybridSearch(db, services.embeddings, question)).map((c) => `${c.documentId} ${c.content}`)

async function submitted(name: string, text: string, query = '') {
  const { id } = (await upload(author, name, html(text), query)).json()
  assert.equal((await act(author, id, 'submit')).statusCode, 204)
  return id as string
}

it('sans connexion, rien n\'est accessible', async () => {
  for (const url of ['/api/revisions', '/api/documents', '/api/users']) {
    assert.equal((await createBrowser(app).send('GET', url)).statusCode, 401, url)
  }
  assert.equal((await upload(createBrowser(app), 'a.html', html('x'))).statusCode, 401)
})

it('le dépôt signale ce qui ne va pas', async () => {
  const code = async (name: string, content: string | Buffer) => (await upload(author, name, content)).json().error
  assert.equal(await code('a.zip', 'x'), 'UNSUPPORTED_FORMAT')
  assert.equal(await code('a.docx', 'pas un docx'), 'UNREADABLE_FILE')
  assert.equal(await code('a.html', '<main></main>'), 'EMPTY_FILE')
  assert.equal((await upload(author, 'a.html', Buffer.alloc(21 * 1024 * 1024))).statusCode, 413)
  assert.equal((await upload(author, 'a.xlsx', createExcel([['A', 'B'], [1, 2]]))).statusCode, 201)
})

it('du dépôt à la réponse : seul un administrateur valide, et la validation indexe', async () => {
  const id = await submitted('zebres.html', 'Les zèbres dorment debout.')
  assert.ok(!(await found('zèbres')).some((c) => c.includes('zèbres')), 'pas encore en service')

  assert.equal((await act(author, id, 'approve')).statusCode, 403)
  assert.equal((await act(author, id, 'reject', { reason: 'x' })).statusCode, 403)
  assert.equal((await act(admin, id, 'approve')).statusCode, 204)
  assert.match((await found('zèbres'))[0]!, /^zebres .*zèbres dorment/s)

  const revision = await read(id, author)
  assert.equal(revision.status, 'approved')
  assert.equal(revision.meta.approved_by, 'admin')
  assert.deepEqual(revision.events.map((e: any) => [e.action, e.userName]),
    [['revision_created', 'author'], ['revision_submitted', 'author'], ['revision_approved', 'admin']])
  assert.equal((await author.send('GET', '/api/documents')).json()[0].id, 'zebres')
})

it('un texte trop long est refusé dès le dépôt, avec sa longueur, sans laisser de brouillon', async () => {
  const count = async () => (await db.query('SELECT count(*)::int AS n FROM revisions')).rows[0].n
  const before = await count()
  const refused = await upload(author, 'manuel.md', `## Manuel\n\n${'mot '.repeat(150_000)}`)
  assert.equal(refused.statusCode, 422)
  const { error, params } = refused.json()
  assert.deepEqual([error, params], ['TEXT_TOO_LONG', { length: 600_010, max: MAX_TEXT_LENGTH }])
  assert.equal(await count(), before)

  const { id } = (await upload(author, 'court.md', `## Court\n\n${'a'.repeat(MAX_TEXT_LENGTH - 10)}`)).json()
  const { lockVersion, meta: { id: _i, source_type: _t, source_ref: _r, status: _s, accepted_alerts: _a, ...meta }, markdown } = await read(id, author)
  assert.equal(markdown.length, MAX_TEXT_LENGTH)
  const save = (text: string) => author.send('PUT', `/api/revisions/${id}`, { lockVersion, meta, markdown: text })
  assert.deepEqual((await save(`${markdown}b`)).json().params, { length: MAX_TEXT_LENGTH + 1, max: MAX_TEXT_LENGTH })
  assert.equal((await save(`${markdown}\n`)).statusCode, 204, 'un texte accepté au dépôt peut toujours être enregistré')
  assert.equal((await author.send('DELETE', `/api/revisions/${id}`)).statusCode, 204)
})

it('chacun ne voit que ses versions', async () => {
  const { id } = (await upload(author, 'prive.html', html('Privé'))).json()
  assert.equal((await other.send('GET', `/api/revisions/${id}`)).statusCode, 404)
  assert.equal((await other.send('GET', `/api/revisions/${id}/source`)).statusCode, 404)
  assert.equal((await act(other, id, 'submit')).statusCode, 404)
  assert.equal((await other.send('DELETE', `/api/revisions/${id}`)).statusCode, 404)
  assert.deepEqual((await other.send('GET', '/api/revisions')).json(), [])
  assert.ok((await admin.send('GET', '/api/revisions')).json().length > 0)
  assert.equal((await author.send('DELETE', `/api/revisions/${id}`)).statusCode, 204)
})

it('on corrige, on est refusé avec un motif, on soumet à nouveau ; les champs réservés sont ignorés', async () => {
  const { id } = (await upload(author, 'tarif.html', html('Location : 50 €'))).json()
  const first = await read(id, author)
  const { id: _i, source_type: _t, source_ref: _r, status: _s, accepted_alerts: _a, ...meta } = first.meta
  const save = (lockVersion: number, markdown: string) => author.send('PUT', `/api/revisions/${id}`,
    { lockVersion, markdown, meta: { ...meta, title: 'Tarifs', status: 'approved', approved_by: 'moi' } })
  assert.equal((await save(first.lockVersion, '## Tarifs\n\nLocation : 500 €')).statusCode, 204)
  assert.equal((await save(first.lockVersion, 'écrase')).json().error, 'STALE_REVISION')

  const edited = await read(id, author)
  assert.equal(edited.title, 'Tarifs')
  assert.equal(edited.meta.status, 'draft')
  assert.equal(edited.meta.approved_by, undefined)
  assert.deepEqual(edited.alerts.map((a: any) => a.params.quantity), ['50 €', '500 €'], 'recomparé au fichier d\'origine')

  await act(author, id, 'submit')
  assert.equal((await save((await read(id)).lockVersion, 'x')).statusCode, 409, 'figé pendant la relecture')
  assert.equal((await act(admin, id, 'approve')).json().error, 'ALERTS_NOT_ACCEPTED')
  assert.equal((await act(admin, id, 'reject', { reason: 'Montant faux' })).statusCode, 204)
  assert.equal((await read(id, author)).rejectionReason, 'Montant faux')
  assert.equal((await act(author, id, 'submit')).statusCode, 204)
  assert.equal((await act(admin, id, 'approve', { acceptAlerts: true })).statusCode, 204)
})

it('on ne valide que la version qu\'on a lue, une seule fois', async () => {
  const id = await submitted('course.html', 'Le lièvre court.')
  const seen = (await read(id)).lockVersion
  await act(admin, id, 'reject', { reason: 'x' })
  await act(author, id, 'submit')
  assert.equal((await admin.send('POST', `/api/revisions/${id}/approve`, { lockVersion: seen })).json().error, 'STALE_REVISION')
  const codes = (await Promise.all([act(admin, id, 'approve'), act(admin, id, 'approve')])).map((r) => r.statusCode)
  assert.deepEqual(codes.sort(), [204, 409])
})

it('si l\'indexation échoue, l\'ancienne version reste en service et l\'on peut réessayer', async () => {
  const first = await submitted('girafe.html', 'Une girafe mesure cinq mètres.')
  await act(admin, first, 'approve')
  const second = await submitted('autre-nom.html', 'Une girafe mesure six mètres.', '?documentId=girafe')
  services.embeddings.embedBatch = async () => { throw new Error('panne') }
  const res = await act(admin, second, 'approve')
  services.embeddings.embedBatch = embedBatch
  assert.deepEqual([res.statusCode, res.json().error], [502, 'INDEXING_FAILED'])
  assert.equal((await read(second)).status, 'submitted')
  assert.match((await found('girafe'))[0]!, /cinq/)

  assert.equal((await act(admin, second, 'approve')).statusCode, 204)
  const answers = (await found('girafe')).filter((c) => c.startsWith('girafe'))
  assert.equal(answers.length, 1)
  assert.match(answers[0]!, /six/)
  assert.equal((await read(first)).status, 'superseded')
})

it('nouvelle version depuis le texte en service, archivage et rétablissement', async () => {
  const id = await submitted('loutre.html', 'La loutre nage.')
  await act(admin, id, 'approve')
  const copy = await read((await author.send('POST', '/api/revisions/from-document', { documentId: 'loutre' })).json().id)
  assert.deepEqual([copy.documentId, copy.status, copy.meta.status, copy.meta.approved_by], ['loutre', 'draft', 'draft', undefined])
  assert.match(copy.markdown, /La loutre nage/)

  const archive = (browser: Browser, archived: boolean) => browser.send('POST', '/api/documents/archive', { documentId: 'loutre', archived })
  const visible = async () => (await found('loutre')).some((c) => c.startsWith('loutre'))
  assert.equal((await archive(author, true)).statusCode, 403)
  assert.equal((await archive(admin, true)).statusCode, 204)
  assert.equal(await visible(), false)
  assert.equal((await archive(admin, false)).statusCode, 204)
  assert.equal(await visible(), true)
})

it('deux fichiers du même nom ne se mélangent pas', async () => {
  const ids = [await submitted('doublon.html', 'Un'), await submitted('doublon.html', 'Deux')]
  assert.deepEqual((await Promise.all(ids.map((id) => read(id)))).map((r) => r.documentId), ['doublon', 'doublon-2'])
})

it('le fichier d\'origine se télécharge intact, sans jamais s\'afficher dans le site', async () => {
  const source = html('<script>alert(1)</script>Texte')
  const { id } = (await upload(author, 'pièce (1).html', source)).json()
  const res = await author.send('GET', `/api/revisions/${id}/source`)
  assert.equal(res.body, source)
  assert.equal(res.headers['content-type'], 'application/octet-stream')
  assert.equal(res.headers['x-content-type-options'], 'nosniff')
  assert.match(res.headers['content-disposition'] as string, /^attachment; filename\*=UTF-8''pi%C3%A8ce%20_1_\.html$/)
})

it('un administrateur peut valider son propre dépôt, mais l\'historique le montre', async () => {
  const { id } = (await upload(admin, 'perso.html', html('Texte'))).json()
  await act(admin, id, 'submit')
  assert.equal((await act(admin, id, 'approve')).statusCode, 204)
  assert.equal((await read(id)).events.at(-1).own, true)
})
