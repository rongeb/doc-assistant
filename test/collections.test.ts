import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import type { Pool } from 'pg'
import { wasDeleted } from '../src/db/documents.ts'
import { createBrowser, createTestApp, createUser, type Browser } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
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
  await Promise.all([createUser(db, 'author@x.test'), createUser(db, 'other@x.test'), createUser(db, 'admin@x.test', 'admin')])
})
after(async () => { await app.close(); await database.close() })

/** De nouveaux navigateurs à chaque partie : la limite de 100 requêtes par minute et par adresse reste active. */
async function signIn() {
  [author, other, admin] = [createBrowser(app), createBrowser(app), createBrowser(app)]
  await Promise.all([author.login('author@x.test'), other.login('other@x.test'), admin.login('admin@x.test')])
}

interface Row { id: string; name: string; isDefault: boolean; documentCount: number }
const list = async (browser = admin): Promise<Row[]> => (await browser.send('GET', '/api/collections/all')).json()
const find = async (name: string) => (await list()).find((c) => c.name === name)
const add = async (name: string): Promise<string> => (await admin.send('POST', '/api/collections', { name })).json().id

async function upload(browser: Browser, name: string, text = 'Texte.', query = '') {
  const body = new FormData()
  body.append('file', new Blob([`<main><h1>${name}</h1><p>${text}</p></main>`]), `${name}.html`)
  return browser.send('POST', `/api/revisions${query}`, body as never)
}
const read = async (id: string, browser = admin) => (await browser.send('GET', `/api/revisions/${id}`)).json()
async function act(browser: Browser, id: string, action: string, extra = {}) {
  const { lockVersion } = await read(id)
  return browser.send('POST', `/api/revisions/${id}/${action}`, { lockVersion, ...extra })
}
async function publish(name: string, query = '', text?: string): Promise<string> {
  const { id } = (await upload(author, name, text, query)).json()
  assert.equal((await act(author, id, 'submit')).statusCode, 204)
  assert.equal((await act(admin, id, 'approve')).statusCode, 204)
  return id
}
const documents = async () => (await admin.send('GET', '/api/documents')).json() as { id: string; collection: string; versionCount: number }[]

describe('catégories', () => {
  before(signIn)

  it('« general » existe toujours ; tous la voient, seul un administrateur gère la liste', async () => {
    assert.deepEqual((await list(author)).map(({ name, isDefault, documentCount }) => [name, isDefault, documentCount]), [['general', true, 0]])
    assert.equal((await createBrowser(app).send('GET', '/api/collections/all')).statusCode, 401)
    const [{ id }] = await list() as [Row]
    assert.equal((await author.send('POST', '/api/collections', { name: 'x' })).statusCode, 403)
    assert.equal((await author.send('PATCH', `/api/collections/${id}`, { name: 'x' })).statusCode, 403)
    assert.equal((await author.send('DELETE', `/api/collections/${id}?moveTo=${id}`)).statusCode, 403)
  })

  it('refuse un nom vide ou déjà pris, majuscules et « Général » compris', async () => {
    const id = await add('  Droit ')
    assert.ok(await find('Droit'), 'espaces retirés')
    for (const name of ['droit', 'Général', 'GENERAL', 'uncategorized']) {
      assert.equal((await admin.send('POST', '/api/collections', { name })).json().error, 'COLLECTION_TAKEN', name)
    }
    assert.equal((await admin.send('POST', '/api/collections', { name: '  ' })).statusCode, 400)
    await add('Paie')
    assert.equal((await admin.send('PATCH', `/api/collections/${id}`, { name: 'PAIE' })).json().error, 'COLLECTION_TAKEN')
    assert.equal((await admin.send('PATCH', `/api/collections/${id}`, { name: 'DROIT' })).statusCode, 204, 'changer les majuscules est permis')
  })

  it('un dépôt va dans « general », ou dans la catégorie choisie ; une catégorie inconnue est refusée', async () => {
    await add('Java')
    const collection = async (query: string) => (await read((await upload(author, 'depot', 'x', query)).json().id)).meta.collection
    assert.equal(await collection(''), 'general')
    assert.equal(await collection('?collection=java'), 'Java', 'nom exact de la catégorie')
    assert.equal((await upload(author, 'depot', 'x', '?collection=Inconnue')).json().error, 'UNKNOWN_COLLECTION')

    const { id } = (await upload(author, 'depot')).json()
    const { lockVersion, markdown, meta } = await read(id)
    const save = (name: string) => author.send('PUT', `/api/revisions/${id}`, { lockVersion, markdown, meta: { ...meta, collection: name } })
    assert.equal((await save('Inconnue')).json().error, 'UNKNOWN_COLLECTION')
    assert.equal((await save('JAVA')).statusCode, 204)
    assert.equal((await read(id)).meta.collection, 'Java')
  })

  it('renommer s\'applique partout, sans nouvelle validation ni nouvel appel à l\'IA', async () => {
    const category = await add('Ressources')
    const published = await publish('conges', '?collection=Ressources')
    const draft = (await upload(author, 'brouillon', 'x', '?collection=Ressources')).json().id
    const before = await read(draft)
    const question = { locale: 'fr', question: 'Combien de congés ?', collection: 'ressources', expectedPassages: ['conges'], mustContain: [], mustNotContain: [] }
    assert.equal((await admin.send('POST', '/api/quality/questions', question)).statusCode, 201)
    await db.query(`INSERT INTO exchanges (id, locale, question, chunk_ids, answer, prompt_version, llm_model, embedding_model, latency_ms, collection)
                    VALUES (gen_random_uuid(), 'fr', 'Une question ?', '{}', 'x', 'x', 'x', 'x', 1, 'Ressources')`)

    services.embeddings.embedBatch = async () => { throw new Error('ne doit pas être appelé') }
    const res = await admin.send('PATCH', `/api/collections/${category}`, { name: 'RH' })
    services.embeddings.embedBatch = embedBatch
    assert.equal(res.statusCode, 204)
    assert.equal((await find('RH'))!.documentCount, 1)
    assert.equal((await documents()).find((d) => d.id === 'conges')!.collection, 'RH')
    assert.equal((await read(published)).meta.collection, 'RH')
    assert.equal((await read(published)).status, 'approved')
    assert.ok((await app.inject('/api/collections')).json().includes('RH'), 'proposée aux visiteurs')
    assert.equal((await admin.send('GET', '/api/quality/questions')).json()[0].collection, 'RH')
    assert.equal((await admin.send('GET', '/api/quality/visitor-questions')).json().items[0].collection, 'RH')

    // Une page ouverte avant le changement ne peut pas remettre l'ancien nom
    const stale = await author.send('PUT', `/api/revisions/${draft}`, { lockVersion: before.lockVersion, markdown: 'x', meta: { ...before.meta, collection: 'RH' } })
    assert.equal(stale.json().error, 'STALE_REVISION')
    // Une nouvelle version repart du bon nom
    const copy = (await author.send('POST', '/api/revisions/from-document', { documentId: 'conges' })).json().id
    assert.equal((await read(copy)).meta.collection, 'RH')
  })

  it('supprimer range d\'abord les documents ailleurs ; « general » reste', async () => {
    const [from, to] = [await add('Doublon'), await add('Bonne')]
    await publish('note', '?collection=Doublon')
    const [general] = await list() as [Row]
    const remove = (id: string, moveTo: string) => admin.send('DELETE', `/api/collections/${id}?moveTo=${moveTo}`)
    assert.equal((await remove(general.id, to)).json().error, 'UNKNOWN_COLLECTION')
    assert.equal((await remove(from, from)).json().error, 'UNKNOWN_COLLECTION')
    assert.equal((await admin.send('PATCH', `/api/collections/${general.id}`, { name: 'Divers' })).json().error, 'UNKNOWN_COLLECTION')
    assert.equal((await remove(from, to)).statusCode, 204)
    assert.equal(await find('Doublon'), undefined)
    assert.equal((await documents()).find((d) => d.id === 'note')!.collection, 'Bonne')
    assert.equal((await remove(from, to)).statusCode, 409, 'déjà supprimée')

    const question = { locale: 'fr', question: 'Quelle note ?', collection: 'Bonne', expectedPassages: ['note'], mustContain: [], mustNotContain: [] }
    const { id } = (await admin.send('POST', '/api/quality/questions', question)).json()
    assert.equal((await remove(to, general.id)).statusCode, 204)
    assert.equal((await documents()).find((d) => d.id === 'note')!.collection, 'general')
    const followed = (await admin.send('GET', '/api/quality/questions')).json() as { id: string; collection: string | null }[]
    assert.equal(followed.find((q) => q.id === id)!.collection, null, 'posée dans « Général », donc partout')
  })

  it('une question de référence ne peut viser qu\'une catégorie existante', async () => {
    const question = { locale: 'fr', question: 'Quelle durée ?', collection: 'Inconnue', expectedPassages: [], mustContain: [], mustNotContain: [] }
    assert.equal((await admin.send('POST', '/api/quality/questions', question)).json().error, 'UNKNOWN_COLLECTION')
  })
})

describe('mise à jour d\'une base existante', () => {
  it('reprend les noms saisis librement, une seule fois', async () => {
    const old = await createDatabase(DIMENSIONS)
    const insert = (id: string, collection: string) => old.db.query(
      `INSERT INTO documents (id, title, collection, document_type, source_type, source_ref, status, content_md, fingerprint, meta)
       VALUES ($1, $1, $2, 'x', 'md', 'x', 'approved', 'x', 'x', jsonb_build_object('collection', $2::text))`, [id, collection])
    for (const [id, name] of [['a', 'java'], ['b', 'Java'], ['c', 'Java'], ['d', 'uncategorized'], ['e', 'Général']] as const) await insert(id, name)
    await old.db.query(`INSERT INTO revisions (document_id, meta, markdown) VALUES ('f', '{"collection": "Rust"}', 'x')`)
    await old.db.query(`INSERT INTO reference_questions (locale, question, collection) VALUES ('fr', 'a', 'Général'), ('fr', 'b', 'java')`)
    await old.applySchema()

    const names = async () => (await old.db.query('SELECT name FROM collections ORDER BY lower(name)')).rows.map((r) => r.name)
    assert.deepEqual(await names(), ['general', 'Java', 'Rust'])
    const { rows } = await old.db.query(`SELECT collection, meta->>'collection' AS meta FROM documents ORDER BY id`)
    assert.deepEqual(rows.map((r) => [r.collection, r.meta]), [...Array(3).fill(['Java', 'Java']), ...Array(2).fill(['general', 'general'])])
    const questions = await old.db.query('SELECT collection FROM reference_questions ORDER BY question')
    assert.deepEqual(questions.rows.map((r) => r.collection), [null, 'Java'], 'poser une question dans « Général », c\'est la poser partout')
    await old.applySchema()
    assert.deepEqual(await names(), ['general', 'Java', 'Rust'])
    await old.close()
  })
})

describe('suppression d\'un document validé', () => {
  before(signIn)

  it('efface tout, sauf l\'historique ; réservé aux administrateurs', async () => {
    const first = await publish('lynx', '', 'Le lynx dort.')
    const draft = (await author.send('POST', '/api/revisions/from-document', { documentId: 'lynx' })).json().id
    assert.equal((await documents()).find((d) => d.id === 'lynx')!.versionCount, 2)

    const remove = (browser: Browser) => browser.send('POST', '/api/documents/delete', { documentId: 'lynx' })
    assert.equal((await remove(author)).statusCode, 403)
    assert.equal((await remove(admin)).statusCode, 204)
    assert.equal((await remove(admin)).json().error, 'UNKNOWN_DOCUMENT')
    for (const id of [first, draft]) assert.equal((await admin.send('GET', `/api/revisions/${id}`)).statusCode, 404)
    const { rows } = await db.query(`SELECT 1 FROM chunks WHERE document_id = 'lynx'`)
    assert.equal(rows.length, 0)
    const { rows: [event] } = await db.query(`SELECT detail FROM events WHERE action = 'document_deleted' AND target = 'lynx'`)
    assert.deepEqual(event.detail, { title: 'lynx', versions: 2 })

    assert.equal(await wasDeleted(db, 'lynx'), true, 'la commande d\'indexation ne le remettra pas en service')
    await publish('lynx')
    assert.equal(await wasDeleted(db, 'lynx'), false, 'déposé à nouveau')
  })

  it('un brouillon jamais publié ne se supprime pas par ici', async () => {
    const { id } = (await upload(author, 'jamais-publie')).json()
    assert.equal((await admin.send('POST', '/api/documents/delete', { documentId: 'jamais-publie' })).json().error, 'UNKNOWN_DOCUMENT')
    assert.equal((await read(id)).status, 'draft')
  })
})

describe('recherche de documents', () => {
  before(signIn)

  const search = async (query: string, browser = admin) =>
    (await browser.send('GET', `/api/documents/search?${query}`)).json() as { total: number; items: { title: string; status: string; revisionId: string | null; documentId: string; authorName: string | null }[] }

  it('trouve dans tous les états, sans accents ni majuscules, par titre ou nom de fichier', async () => {
    await add('Marine')
    const old = await publish('Récif été', '?collection=Marine')
    const second = (await author.send('POST', '/api/revisions/from-document', { documentId: 'recif-ete' })).json().id
    await act(author, second, 'submit')
    const found = await search('q=RECIF ete.html')
    assert.deepEqual(found.items.map((i) => [i.status, i.revisionId, i.authorName]), [['submitted', second, 'author'], ['approved', old, null]])
    assert.deepEqual((await search('q=ete recif')).items.map((i) => i.status), ['submitted', 'approved'])

    await act(admin, second, 'approve')
    assert.deepEqual((await search('q=recif')).items.map((i) => i.status).sort(), ['approved', 'superseded'])
    await admin.send('POST', '/api/documents/archive', { documentId: 'recif-ete', archived: true })
    assert.deepEqual((await search('q=recif&status=archived&collection=marine')).items.map((i) => i.revisionId), [second])
    assert.equal((await search('q=recif&status=approved')).total, 0)
    assert.equal((await search('q=recif&collection=general')).total, 0)
    assert.equal((await search('q=100%25')).total, 0, '% n\'est pas un joker')
    assert.equal((await read(second)).status, 'archived', 'l\'état suit celui du document')
    assert.ok((await admin.send('GET', '/api/revisions')).json().some((r: any) => r.id === second && r.status === 'archived'))
  })

  it('un contributeur ne voit des autres que les documents publiés, sans lien vers leurs versions', async () => {
    await publish('Phare')
    await upload(author, 'Phare secret')
    assert.deepEqual((await search('q=phare', other)).items.map((i) => [i.title, i.revisionId]), [['Phare', null]])
    assert.equal((await search('q=phare', author)).total, 2)
    assert.equal((await createBrowser(app).send('GET', '/api/documents/search')).statusCode, 401)
  })

  it('par pages, avec le total', async () => {
    await db.query(`INSERT INTO revisions (document_id, meta, markdown, created_by)
                    SELECT 'lot-' || n, jsonb_build_object('title', 'Lot ' || n, 'collection', 'general', 'source_ref', 'x'), 'x', (SELECT id FROM users LIMIT 1)
                    FROM generate_series(1, 30) n`)
    const [first, second] = [await search('q=lot'), await search('q=lot&page=2')]
    assert.deepEqual([first.total, first.items.length, second.items.length], [30, 25, 5])
    assert.equal(new Set([...first.items, ...second.items].map((i) => i.documentId)).size, 30)
    assert.equal((await admin.send('GET', '/api/documents/search?status=nope')).statusCode, 400)
  })
})

describe('approbation automatique', () => {
  before(signIn)

  const enable = (browser: Browser, enabled = true) => browser.send('PUT', '/api/auth/auto-approve', { enabled })
  const submitted = async (browser: Browser, name: string, text?: string) => {
    const { id } = (await upload(browser, name, text)).json()
    return { id: id as string, res: await act(browser, id, 'submit') }
  }

  it('désactivée au départ, réservée aux administrateurs, et rappelée par la session', async () => {
    const session = async () => (await admin.send('GET', '/api/auth/session')).json().user.autoApprove
    assert.equal(await session(), false)
    assert.equal((await enable(author)).statusCode, 403)
    assert.equal((await read((await submitted(admin, 'sans')).id)).status, 'submitted')
    assert.equal((await enable(admin)).statusCode, 204)
    assert.equal(await session(), true)
  })

  it('publie son propre dépôt sans alerte, et l\'historique le dit', async () => {
    const { id, res } = await submitted(admin, 'auto', 'Le paresseux dort.')
    assert.equal(res.statusCode, 204)
    const revision = await read(id)
    assert.equal(revision.status, 'approved')
    assert.deepEqual([revision.events.at(-1).action, revision.events.at(-1).automatic, revision.events.at(-1).own], ['revision_approved', true, true])
    assert.ok((await documents()).some((d) => d.id === 'auto'))
  })

  it('jamais avec une alerte, ni pour le dépôt d\'un autre', async () => {
    const { id } = (await upload(admin, 'alerte')).json()
    const { lockVersion, meta } = await read(id)
    await admin.send('PUT', `/api/revisions/${id}`, { lockVersion, meta, markdown: 'Sans aucun titre' })
    assert.equal((await act(admin, id, 'submit')).statusCode, 204)
    assert.equal((await read(id)).status, 'submitted')

    assert.equal((await read((await submitted(author, 'autre')).id)).status, 'submitted')
    const theirs = (await upload(author, 'soumis-par-admin')).json().id
    await act(admin, theirs, 'submit')
    assert.equal((await read(theirs)).status, 'submitted')
  })

  it('si la publication échoue, le document attend une validation normale', async () => {
    services.embeddings.embedBatch = async () => { throw new Error('panne') }
    const { id, res } = await submitted(admin, 'panne')
    services.embeddings.embedBatch = embedBatch
    assert.equal(res.json().error, 'INDEXING_FAILED')
    assert.equal((await read(id)).status, 'submitted')
    assert.equal((await act(admin, id, 'approve')).statusCode, 204)
  })

  it('un administrateur redevenu contributeur perd ce réglage', async () => {
    const id = await createUser(db, 'second@x.test', 'admin')
    const second = createBrowser(app)
    await second.login('second@x.test')
    await enable(second)
    const role = (value: string) => admin.send('PATCH', `/api/users/${id}`, { role: value })
    await role('contributor')
    await role('admin')
    assert.equal((await second.login('second@x.test')).json().autoApprove, false)
  })
})
