import * as client from 'openid-client'
import type { Config } from '../config.ts'

export type ProviderName = 'google' | 'microsoft'
export interface ProviderSettings { issuer: string; clientId: string; clientSecret: string; insecure?: boolean }
export type ProviderSettingsMap = Partial<Record<ProviderName, ProviderSettings>>

export interface OidcFlow { state: string; nonce: string; codeVerifier: string }
export interface OidcIdentity { issuer: string; subject: string }

export interface OidcProviders {
  names: ProviderName[]
  start(name: ProviderName): Promise<{ url: string; flow: OidcFlow }>
  finish(name: ProviderName, query: string, flow: OidcFlow): Promise<OidcIdentity>
}

/** Un fournisseur n'est proposé que s'il est activé ; loadConfig garantit alors son identifiant et son secret. */
export function providersFromConfig(config: Config): ProviderSettingsMap {
  return {
    ...(config.GOOGLE_LOGIN && {
      google: { issuer: 'https://accounts.google.com', clientId: config.GOOGLE_CLIENT_ID, clientSecret: config.GOOGLE_CLIENT_SECRET },
    }),
    ...(config.MICROSOFT_LOGIN && {
      microsoft: {
        issuer: `https://login.microsoftonline.com/${config.MICROSOFT_TENANT}/v2.0`,
        clientId: config.MICROSOFT_CLIENT_ID, clientSecret: config.MICROSOFT_CLIENT_SECRET,
      },
    }),
  }
}

/** Code d'autorisation avec PKCE, state et nonce ; openid-client vérifie la signature et le contenu du jeton d'identité. */
export function createOidc(settings: ProviderSettingsMap, publicUrl: string): OidcProviders {
  const cache = new Map<ProviderName, Promise<client.Configuration>>()

  function configuration(name: ProviderName) {
    let found = cache.get(name)
    if (!found) {
      const s = settings[name]!
      found = client.discovery(new URL(s.issuer), s.clientId, undefined, client.ClientSecretPost(s.clientSecret),
        s.insecure ? { execute: [client.allowInsecureRequests] } : undefined)
      // En cas de panne, la prochaine connexion réessaiera
      found.catch(() => cache.delete(name))
      cache.set(name, found)
    }
    return found
  }
  const callbackUrl = (name: ProviderName) => `${publicUrl}/api/auth/oidc/${name}/callback`

  return {
    names: Object.keys(settings) as ProviderName[],
    async start(name) {
      const flow = { state: client.randomState(), nonce: client.randomNonce(), codeVerifier: client.randomPKCECodeVerifier() }
      const url = client.buildAuthorizationUrl(await configuration(name), {
        redirect_uri: callbackUrl(name), scope: 'openid', state: flow.state, nonce: flow.nonce,
        code_challenge: await client.calculatePKCECodeChallenge(flow.codeVerifier), code_challenge_method: 'S256',
        prompt: 'select_account',
      })
      return { url: url.href, flow }
    },
    async finish(name, query, flow) {
      const tokens = await client.authorizationCodeGrant(await configuration(name), new URL(callbackUrl(name) + query), {
        expectedState: flow.state, expectedNonce: flow.nonce, pkceCodeVerifier: flow.codeVerifier, idTokenExpected: true,
      })
      const claims = tokens.claims()!
      return { issuer: claims.iss, subject: claims.sub }
    },
  }
}
