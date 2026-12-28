import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, it } from 'node:test'
import type { FastifyInstance } from 'fastify'
import { convertPage } from '../src/ingestion/convert.ts'
import { createPageFetcher, isPublicAddress } from '../src/ingestion/web-page.ts'
import { createBrowser, createTestApp, createUser, type Browser } from './helpers/app.ts'
import { createDatabase } from './helpers/database.ts'
import { DIMENSIONS, fakeServices } from './helpers/services.ts'

const PAGE = '<title>Site</title><nav>Menu</nav><main><h1>Horaires d\'été</h1><p>Ouvert 6 jours. <a href="/tarifs">Tarifs</a></p></main>'
const routes: Record<string, RequestListener> = {
  '/aide/horaires.html': (_, res) => res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE),
  '/latin': (_, res) => res.writeHead(200, { 'content-type': 'text/html' })
    .end(Buffer.from(`<meta charset="iso-8859-1">${PAGE}`, 'latin1')),
  '/deplacee': (_, res) => res.writeHead(301, { location: '/aide/horaires.html#bas' }).end(),
  '/vers-interne': (_, res) => res.writeHead(302, { location: 'http://10.0.0.1/' }).end(),
  '/vers-nom-interne': (_, res) => res.writeHead(302, { location: 'http://localhost:1/' }).end(),
  '/vers-fichier': (_, res) => res.writeHead(302, { location: 'file:///etc/passwd' }).end(),
  '/boucle': (_, res) => res.writeHead(302, { location: '/boucle' }).end(),
  '/pdf': (_, res) => res.writeHead(200, { 'content-type': 'application/pdf' }).end('%PDF'),
  '/vide': (_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end('<main></main>'),
  '/enorme': (_, res) => res.writeHead(200, { 'content-type': 'text/html' }).end(Buffer.alloc(6 * 1024 * 1024, 'a')),
}
let hits = 0
const site = createServer((req, res) => {
  hits++
  const route = routes[req.url!]
  if (route) route(req, res)
  else res.writeHead(404).end()
})

let base: string
let database: Awaited<ReturnType<typeof createDatabase>>
let app: FastifyInstance
let strictApp: FastifyInstance          // avec le vrai contrôle d'adresses
let author: Browser

before(async () => {
  await new Promise<void>((resolve) => { site.listen(0, '127.0.0.1', resolve) })
  const { port } = site.address() as AddressInfo
  base = `http://127.0.0.1:${port}`
  database = await createDatabase(DIMENSIONS)
  const { services } = fakeServices()
  app = await createTestApp(database.db, { services, fetchPage: createPageFetcher((ip, p) => ip === '127.0.0.1' && p === port) })
  strictApp = await createTestApp(database.db, { services })
  await createUser(database.db, 'author@x.test')
  author = createBrowser(app)
  await author.login('author@x.test')
})
after(async () => {
  await Promise.all([app.close(), strictApp.close()])
  site.close()
  await database.close()
})

const add = (url: string, extra = {}) => author.send('POST', '/api/revisions/from-url', { url, ...extra })

it('distingue les adresses publiques des adresses internes', () => {
  for (const ip of ['8.8.8.8', '172.32.0.1', '100.128.0.1', '2606:4700::1111']) assert.ok(isPublicAddress(ip), ip)
  for (const ip of [
    '0.0.0.0', '10.1.2.3', '100.64.0.1', '127.0.0.1', '169.254.169.254', '172.16.0.1', '172.31.255.255', '192.168.1.1',
    '224.0.0.1', '255.255.255.255', '::', '::1', '::ffff:127.0.0.1', '::ffff:8.8.8.8', '64:ff9b::7f00:1', 'fe80::1', 'fc00::1',
    '2002:7f00:1::', '2001:db8::1', 'localhost', '',
  ]) assert.ok(!isPublicAddress(ip), ip)
})

it('refuse les adresses internes sans jamais les joindre, quelle que soit leur écriture', async () => {
  const browser = createBrowser(strictApp)
  await browser.login('author@x.test')
  const port = new URL(base).port
  const before = hits
  for (const url of [
    base, `http://localhost:${port}/`, `http://2130706433:${port}/`, `http://0x7f.1:${port}/`, `http://[::1]:${port}/`,
    `http://[::ffff:127.0.0.1]:${port}/`, 'http://localhost/', 'http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/',
    'http://8.8.8.8:22/',
  ]) {
    const res = await browser.send('POST', '/api/revisions/from-url', { url }, { 'x-forwarded-for': `10.9.0.${Math.floor(Math.random() * 250)}` })
    assert.equal(res.json().error, 'PAGE_REFUSED', url)
  }
  assert.equal(hits, before)
})

it('n\'accepte que http et https, sans identifiants', async () => {
  const fetchPage = createPageFetcher(() => true)
  for (const url of ['file:///etc/passwd', 'ftp://exemple.fr/', 'javascript:alert(1)', 'pas une adresse', base.replace('://', '://moi:secret@')]) {
    await assert.rejects(fetchPage(url), { code: 'PAGE_REFUSED' }, url)
  }
})

it('une redirection est suivie, mais chaque étape est contrôlée', async () => {
  const fetchPage = createPageFetcher((ip) => ip === '127.0.0.1')
  assert.equal((await fetchPage(`${base}/deplacee`)).url, `${base}/aide/horaires.html`)
  await assert.rejects(fetchPage(`${base}/vers-interne`), { code: 'PAGE_REFUSED' })
  await assert.rejects(fetchPage(`${base}/vers-fichier`), { code: 'PAGE_REFUSED' })
  const { port } = new URL(base)
  await assert.rejects(createPageFetcher((_, p) => p === Number(port))(`${base}/vers-nom-interne`), { code: 'PAGE_REFUSED' }, 'nom résolu')
  await assert.rejects(fetchPage(`${base}/boucle`), { code: 'PAGE_UNREACHABLE' })
})

it('la page devient un brouillon, avec son lien et son fichier d\'origine', async () => {
  const res = await add(`${base}/deplacee`)
  assert.equal(res.statusCode, 201)
  const { id } = res.json()
  const revision = (await author.send('GET', `/api/revisions/${id}`)).json()
  assert.equal(revision.status, 'draft')
  assert.equal(revision.title, 'Horaires d\'été')
  assert.equal(revision.documentId, 'aide-horaires')
  assert.equal(revision.meta.public_url, `${base}/aide/horaires.html`)
  assert.equal(revision.meta.source_ref, `${base}/aide/horaires.html`)
  assert.match(revision.markdown, /^## Horaires d'été\n\nOuvert 6 jours\. \[Tarifs\]\(http:\/\/127\.0\.0\.1:\d+\/tarifs\)$/)
  assert.deepEqual(revision.alerts, [])
  assert.equal((await author.send('GET', `/api/revisions/${id}/source`)).body, PAGE)
})

it('respecte l\'encodage annoncé par la page', async () => {
  const { html } = await createPageFetcher(() => true)(`${base}/latin`)
  assert.match(html, /Horaires d'été/)
})

it('explique pourquoi une page n\'est pas importée', async () => {
  for (const [path, code] of [
    ['/absente', 'PAGE_UNREACHABLE'], ['/pdf', 'NOT_A_WEB_PAGE'], ['/vide', 'EMPTY_FILE'], ['/enorme', 'PAGE_TOO_LARGE'],
  ] as const) assert.equal((await add(base + path)).json().error, code, path)
  assert.equal((await add(`${base}/aide/horaires.html`, { documentId: 'inconnu' })).json().error, 'UNKNOWN_DOCUMENT')
  const visitor = createBrowser(app)
  assert.equal((await visitor.send('POST', '/api/revisions/from-url', { url: base })).statusCode, 401)
})

it('nomme le document d\'après l\'adresse et ne colle pas les cellules', () => {
  const name = (address: string) => convertPage('<p>x</p>', address).meta.id
  assert.equal(name('https://www.exemple.fr/'), 'www-exemple-fr')
  assert.equal(name('https://exemple.fr/v1.2/faq?x=1'), 'v1-2-faq')
  assert.equal(name('https://exemple.fr/%C3%A9t%C3%A9.php'), 'ete')
  const table = '<h2>A</h2><table><tr><th>Âge</th><th>Prix</th></tr><tr><td>10</td><td>5 €</td></tr></table>'
  assert.deepEqual(convertPage(table, 'https://exemple.fr/').alerts, [])
})
