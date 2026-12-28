import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createServer as createTcpServer, type AddressInfo, type Server } from 'node:net'
import { describe, it, type TestContext } from 'node:test'
import { createMailer } from '../src/auth/mailer.ts'
import { loadConfig } from '../src/config.ts'
import type { Candidate } from '../src/search/hybrid.ts'
import { createServices } from '../src/services/index.ts'
import { env } from './helpers/app.ts'

async function listen(t: TestContext, server: Server): Promise<string> {
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  t.after(() => new Promise((resolve) => { server.close(resolve) }))
  return `127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** Faux fournisseur : garde les demandes reçues et répond ce que le test décide. */
async function provider(t: TestContext, respond: (body: any, res: ServerResponse) => void) {
  const requests: { url: string; authorization?: string; body: any }[] = []
  const server = createServer(async (req: IncomingMessage, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const body = JSON.parse(text)
    requests.push({ url: req.url!, authorization: req.headers.authorization, body })
    respond(body, res)
  })
  t.after(() => server.closeAllConnections())
  const url = `http://${await listen(t, server)}`
  const services = (overrides = {}, onFailure?: (e: unknown) => void) => createServices(loadConfig({
    ...env, OPENAI_API_KEY: 'cle', OPENAI_BASE_URL: `${url}/v1`, LLM_API: 'chat', EMBEDDING_DIMS: 3,
    RERANK_URL: `${url}/rerank`, RERANK_MODEL: 'tri', RERANK_API_KEY: 'cle-tri', ...overrides,
  }), onFailure)
  return { requests, services }
}
const json = (res: ServerResponse, body: unknown, status = 200) =>
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))

describe('réglages', () => {
  // Dans un processus à part : le SDK lit process.env dès son chargement
  it('.env.example convient tel quel, une fois la clé renseignée', () => {
    const { OPENAI_BASE_URL: _, ...parent } = process.env
    const { status, stderr } = spawnSync(process.execPath, ['--env-file=.env.example', '--input-type=module', '-e', `
      const { createServices } = await import('./src/services/index.ts')
      const { loadConfig } = await import('./src/config.ts')
      createServices(loadConfig())
    `], { env: { ...parent, OPENAI_API_KEY: 'cle' }, encoding: 'utf8' })
    assert.equal(status, 0, stderr)
  })
})

describe('vecteurs', () => {
  const vectors = (body: any, res: ServerResponse, size = 3) => json(res, {
    object: 'list', model: 'x', usage: { prompt_tokens: 1, total_tokens: 1 },
    data: body.input.map((text: string, index: number) => ({ object: 'embedding', index, embedding: [Number(text), ...Array(size - 1).fill(0)] })),
  })

  it('envoie les textes par lots et garde leur ordre', async (t) => {
    const { requests, services } = await provider(t, vectors)
    const result = await services().embeddings.embedBatch(Array.from({ length: 200 }, (_, i) => String(i)))
    assert.deepEqual(result.map((v) => v[0]), Array.from({ length: 200 }, (_, i) => i))
    assert.deepEqual(requests.map((r) => r.body.input.length), [96, 96, 8])
    assert.equal(requests[0]!.body.dimensions, 3)
    assert.equal(requests[0]!.authorization, 'Bearer cle')
  })

  it('refuse un modèle qui ne respecte pas la dimension de la base', async (t) => {
    const { services } = await provider(t, (body, res) => vectors(body, res, 5))
    await assert.rejects(services().embeddings.embed('1'), /returned 5 dimensions instead of 3/)
  })
})

describe('reranker', () => {
  const candidates = ['a', 'b', 'c'].map((content) => ({ content }) as Candidate)

  it('réordonne, note, et ignore une position inventée', async (t) => {
    const { requests, services } = await provider(t, (_, res) => json(res, {
      results: [{ index: 2, relevance_score: 0.9 }, { index: 9, relevance_score: 0.8 }, { index: 0, relevance_score: 0.1 }],
    }))
    assert.deepEqual(await services().reranker.rerank('q', candidates, 2),
      [{ content: 'c', scoreRerank: 0.9 }, { content: 'a', scoreRerank: 0.1 }])
    assert.deepEqual(requests[0], {
      url: '/rerank', authorization: 'Bearer cle-tri', body: { model: 'tri', query: 'q', documents: ['a', 'b', 'c'], top_n: 2 },
    })
  })

  it('en erreur, garde l\'ordre et prévient ; sans adresse, n\'appelle personne', async (t) => {
    const { requests, services } = await provider(t, (_, res) => json(res, {}, 500))
    const failures: unknown[] = []
    assert.deepEqual(await services({}, (e) => failures.push(e)).reranker.rerank('q', candidates, 2), candidates.slice(0, 2))
    assert.match(String(failures[0]), /HTTP 500/)
    assert.deepEqual(await services({ RERANK_URL: '' }).reranker.rerank('q', candidates, 1), candidates.slice(0, 1))
    assert.equal(requests.length, 1)
  })
})

describe('rédaction', () => {
  const read = async (text: AsyncIterable<string>) => { const parts: string[] = []; for await (const p of text) parts.push(p); return parts }

  it('transmet les consignes, renvoie le texte au fil de l\'eau et le nombre de tokens', async (t) => {
    const { requests, services } = await provider(t, (_, res) => {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      const event = (data: object) => res.write(`data: ${JSON.stringify({ id: '1', object: 'chat.completion.chunk', created: 1, model: 'x', ...data })}\n\n`)
      for (const content of ['21 ', 'jours']) event({ choices: [{ index: 0, delta: { role: 'assistant', content }, finish_reason: null }] })
      event({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
      event({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 3, total_tokens: 15 } })
      res.end('data: [DONE]\n\n')
    })
    const draft = services().writer.write({ instructions: 'Consignes', message: 'Durée ?' })
    assert.deepEqual(await read(draft.text), ['21 ', 'jours'])
    assert.deepEqual(await draft.usage(), { tokensIn: 12, tokensOut: 3 })
    const [{ url, body }] = requests as [typeof requests[0]]
    assert.equal(url, '/v1/chat/completions')
    assert.deepEqual(body.messages.map((m: any) => m.role), ['system', 'user'])
    assert.equal(body.messages[0].content, 'Consignes')
  })

  it('une panne du fournisseur lève une erreur au lieu d\'une réponse vide', async (t) => {
    const { services } = await provider(t, (_, res) => json(res, { error: { message: 'clé refusée' } }, 401))
    await assert.rejects(read(services().writer.write({ instructions: 'x', message: 'x' }).text), /clé refusée/)
  })
})

describe('e-mails', () => {
  it('envoie le lien, dans la langue de la personne', async (t) => {
    let received = ''
    const host = await listen(t, createTcpServer((socket) => {
      let data = false
      socket.write('220 test\r\n')
      socket.on('data', (chunk) => {
        const text = chunk.toString()
        received += text
        if (data) { if (received.includes('\r\n.\r\n')) { data = false; socket.write('250 ok\r\n') } return }
        if (/^DATA/.test(text)) { data = true; socket.write('354 go\r\n') }
        else if (/^QUIT/.test(text)) socket.end('221 bye\r\n')
        else socket.write('250 ok\r\n')
      })
    }))
    const mailer = createMailer(`smtp://${host}`, 'assistant@x.test')!
    await mailer.send({ to: 'camille@x.test', purpose: 'reset', locale: 'fr', url: 'https://docs.test/a#jeton' })
    assert.match(received, /MAIL FROM:<assistant@x\.test>/)
    assert.match(received, /RCPT TO:<camille@x\.test>/)
    assert.match(received, /https:\/\/docs\.test\/a#jeton/)
    assert.match(received, /Subject: =\?UTF-8\?/)
  })

  it('sans serveur d\'envoi, il n\'y a pas d\'expéditeur', () => {
    assert.equal(createMailer('', ''), null)
  })
})
