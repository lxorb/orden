import { X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import { connect } from 'node:tls'

export interface Party {
  name: string
  organization: string[]
}
export interface Link {
  to: Party
  by: Party
  from: number
  until: number
  serial: string
  sha256: string
  root: boolean
}
export interface Certificate {
  secure: boolean
  separately: boolean
  chain: Link[]
}
interface Served {
  data: string
  issuerCert?: Served
}
const PATIENCE = 5000
const served = new Map<string, { secure: boolean; chain: string[] }>()
export function partyOf(text: string): Party {
  const named = (key: string): string[] =>
    text.split('\n').flatMap((line) => (line.startsWith(`${key}=`) ? [line.slice(key.length + 1)] : []))
  return { name: named('CN')[0] ?? '', organization: named('O') }
}
export function serialOf(hex: string): string {
  const even = hex.length % 2 ? `0${hex}` : hex
  const whole = parseInt(even.slice(0, 2), 16) >= 0x80 ? `00${even}` : even
  return (whole.toUpperCase().match(/../g) ?? []).join(':')
}
export function linkOf(pem: string | Buffer): Link | null {
  try {
    const one = new X509Certificate(pem)
    return {
      to: partyOf(one.subject),
      by: partyOf(one.issuer),
      from: Date.parse(one.validFrom),
      until: Date.parse(one.validTo),
      serial: serialOf(one.serialNumber),
      sha256: one.fingerprint256,
      root: one.checkIssued(one),
    }
  } catch {
    return null
  }
}
export function chainOf(secure: boolean, separately: boolean, chain: (string | Buffer)[]): Certificate | null {
  const links: Link[] = []
  for (const one of chain) {
    const link = linkOf(one)
    if (!link) break
    links.push(link)
  }
  return links.length ? { secure, separately, chain: links } : null
}
export function heard(host: string, secure: boolean, certificate: Served): void {
  const chain: string[] = []
  for (let one: Served | undefined = certificate; one && chain.length < 10; one = one.issuerCert) {
    if (chain.includes(one.data)) break
    chain.push(one.data)
  }
  served.set(host, { secure, chain })
}
function separately(host: string, port: number): Promise<Buffer[]> {
  return new Promise((done) => {
    const socket = connect({
      host,
      port,
      rejectUnauthorized: false,
      ...(isIP(host) ? {} : { servername: host }),
    })
    const end = (chain: Buffer[]): void => {
      socket.destroy()
      done(chain)
    }
    socket.setTimeout(PATIENCE, () => end([]))
    socket.once('error', () => end([]))
    socket.once('secureConnect', () => {
      const chain: Buffer[] = []
      let one = socket.getPeerCertificate(true) as { raw?: Buffer; issuerCertificate?: unknown } | undefined
      for (let raw = one?.raw; raw && chain.length < 10; raw = one?.raw) {
        const next = raw
        if (chain.some((seen) => seen.equals(next))) break
        chain.push(next)
        one = one?.issuerCertificate as typeof one
      }
      end(chain)
    })
  })
}
export async function certificateOf(address: string): Promise<Certificate | null> {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const known = served.get(host)
  const said = known ? chainOf(known.secure, false, known.chain) : null
  return said ?? chainOf(true, true, await separately(host, Number(url.port || 443)))
}
