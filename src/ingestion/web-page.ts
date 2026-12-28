import dns from 'node:dns'
import http from 'node:http'
import https from 'node:https'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { PageRefused, PageTooLarge, PageUnreachable, NotAWebPage } from './errors.ts'

const MAX_SIZE = 5 * 1024 * 1024
const MAX_REDIRECTS = 5
const TIMEOUT = 15_000

export interface WebPage { url: string; content: Buffer; html: string }
export type FetchPage = (address: string) => Promise<WebPage>

// Réseaux internes ou réservés : le serveur ne doit pas servir de passerelle vers eux
const reserved = new BlockList()
for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) reserved.addSubnet(network, prefix)
for (const [network, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  reserved.addSubnet(network, prefix, 'ipv6')
}
const globalIpv6 = new BlockList()
globalIpv6.addSubnet('2000::', 3, 'ipv6')

export function isPublicAddress(ip: string): boolean {
  if (isIP(ip) === 4) return !reserved.check(ip)
  // le reste d'IPv6 est interne, ou cache une adresse IPv4 (::ffff:127.0.0.1)
  return isIP(ip) === 6 && globalIpv6.check(ip, 'ipv6') && !reserved.check(ip, 'ipv6')
}

/** Adresse et port acceptés ; remplacé dans les tests, qui servent leurs pages sur 127.0.0.1. */
export type IsAllowed = (ip: string, port: number) => boolean
const isAllowedByDefault: IsAllowed = (ip, port) => (port === 80 || port === 443) && isPublicAddress(ip)

function parseAddress(address: string, base?: string): URL {
  const url = URL.parse(address, base)
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new PageRefused()
  url.hash = ''
  return url
}

export function createPageFetcher(isAllowed: IsAllowed = isAllowedByDefault): FetchPage {
  function get(url: URL, signal: AbortSignal): Promise<http.IncomingMessage> {
    const port = Number(url.port) || (url.protocol === 'https:' ? 443 : 80)
    const host = url.hostname.replace(/^\[|\]$/g, '')
    if (isIP(host) && !isAllowed(host, port)) throw new PageRefused()

    // Contrôle fait sur l'adresse réellement utilisée : un second appel au DNS pourrait en donner une autre
    const lookup: LookupFunction = (name, options, callback) => {
      dns.lookup(name, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, '')
        if (!addresses.length || !addresses.every((a) => isAllowed(a.address, port))) return callback(new PageRefused(), '')
        if (options.all) callback(null, addresses)
        else callback(null, addresses[0]!.address, addresses[0]!.family)
      })
    }
    return new Promise((resolve, reject) => {
      (url.protocol === 'https:' ? https : http).get(url, {
        agent: false, lookup, signal,
        headers: { accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity', 'user-agent': 'doc-assistant' },
      }, resolve).on('error', reject)
    })
  }

  async function download(address: string): Promise<WebPage> {
    const signal = AbortSignal.timeout(TIMEOUT)          // pour l'ensemble, redirections comprises
    let url = parseAddress(address)
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      const res = await get(url, signal)
      const status = res.statusCode ?? 0
      if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
        res.destroy()
        url = parseAddress(res.headers.location, url.href)          // chaque étape est contrôlée à nouveau
        continue
      }
      if (status !== 200 || (res.headers['content-encoding'] ?? 'identity') !== 'identity') {
        res.destroy()
        throw new PageUnreachable()
      }
      const type = res.headers['content-type'] ?? ''
      if (!/^\s*(text\/html|application\/xhtml\+xml)\b/i.test(type)) {
        res.destroy()
        throw new NotAWebPage()
      }
      const content = await readBody(res)
      return { url: url.href, content, html: decode(content, type) }
    }
    throw new PageUnreachable()
  }

  return async (address) => {
    try {
      return await download(address)
    } catch (err) {
      if ([PageRefused, PageTooLarge, PageUnreachable, NotAWebPage].some((E) => err instanceof E)) throw err
      throw new PageUnreachable({ cause: err })          // DNS, certificat, connexion ou délai
    }
  }
}

async function readBody(res: http.IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of res) {          // en sortir par une erreur ferme la connexion
    size += chunk.length
    if (size > MAX_SIZE) throw new PageTooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

/** Encodage annoncé par le serveur, sinon par la page, sinon UTF-8. */
function decode(content: Buffer, contentType: string): string {
  const charset = /charset=["']?([\w-]+)/i
  const label = (charset.exec(contentType) ?? charset.exec(content.toString('latin1', 0, 2048)))?.[1] ?? 'utf-8'
  try {
    return new TextDecoder(label).decode(content)
  } catch {
    return content.toString('utf8')          // encodage inconnu
  }
}
