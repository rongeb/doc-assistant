import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'

/** Faux Google ou Microsoft : même protocole, vrais jetons signés, sans page de connexion. */
export async function createFakeProvider(port = 0) {
  const { privateKey, publicKey } = await generateKeyPair('RS256')
  const jwk = { ...await exportJWK(publicKey), kid: 'k1', alg: 'RS256', use: 'sig' }
  const codes = new Map<string, URLSearchParams>()
  /** `subject` : qui se connecte ; `claims` : pour fausser le jeton. */
  const next = { subject: 'person-1', claims: {} as Record<string, unknown> }
  let issuer = ''

  const server = createServer(async (req, res) => {
    const url = new URL(req.url!, issuer)
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
    }
    if (url.pathname === '/.well-known/openid-configuration') {
      return json(200, {
        issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'], subject_types_supported: ['public'], id_token_signing_alg_values_supported: ['RS256'],
      })
    }
    if (url.pathname === '/jwks') return json(200, { keys: [jwk] })
    if (url.pathname === '/authorize') {
      const code = randomUUID()
      codes.set(code, url.searchParams)
      const back = new URL(url.searchParams.get('redirect_uri')!)
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state')!)
      return res.writeHead(302, { location: back.href }).end()
    }
    let body = ''
    for await (const chunk of req) body += chunk
    const form = new URLSearchParams(body)
    const asked = codes.get(form.get('code')!)
    codes.delete(form.get('code')!)
    const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url')
    if (!asked || asked.get('code_challenge') !== challenge || form.get('client_secret') !== 'secret') return json(400, { error: 'invalid_grant' })
    const now = Math.floor(Date.now() / 1000)
    const idToken = await new SignJWT({
      iss: issuer, sub: next.subject, aud: 'client', iat: now, exp: now + 300, nonce: asked.get('nonce'), ...next.claims,
    }).setProtectedHeader({ alg: 'RS256', kid: 'k1' }).sign(privateKey)
    return json(200, { access_token: 'x', token_type: 'Bearer', id_token: idToken })
  })
  await new Promise<void>((resolve) => { server.listen(port, '127.0.0.1', resolve) })
  // localhost et non 127.0.0.1 : pour le navigateur, c'est un autre site, comme le vrai Google
  issuer = `http://localhost:${(server.address() as AddressInfo).port}`

  return {
    next,
    settings: { issuer, clientId: 'client', clientSecret: 'secret', insecure: true },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()) }),
  }
}
