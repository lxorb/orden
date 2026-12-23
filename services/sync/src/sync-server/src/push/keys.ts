import { base64UrlOf, fromBase64 } from '../crypto'

const encoder = new TextEncoder()
export async function signedToken(
  header: Record<string, string>,
  claims: Record<string, string | number>,
  key: CryptoKey,
): Promise<string> {
  const head = base64UrlOf(encoder.encode(JSON.stringify(header)))
  const body = base64UrlOf(encoder.encode(JSON.stringify(claims)))
  const algorithm = key.algorithm.name === 'ECDSA' ? { name: 'ECDSA', hash: 'SHA-256' } : { name: key.algorithm.name }
  const signature = await crypto.subtle.sign(algorithm, key, encoder.encode(`${head}.${body}`))
  return `${head}.${body}.${base64UrlOf(new Uint8Array(signature))}`
}
export function pemKey(pem: string, kind: 'rsa' | 'ec'): Promise<CryptoKey> {
  const body = pem.replace(/-----(BEGIN|END) [^-]+-----|\\n|\s+/g, '')
  const algorithm =
    kind === 'rsa' ? { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } : { name: 'ECDSA', namedCurve: 'P-256' }
  return crypto.subtle.importKey('pkcs8', fromBase64(body), algorithm, false, ['sign'])
}
