import { hexOf, utf8 } from './bytes'
import { idsByPassword, watchedLogins } from './monitor'
import { jsonIn, recordIn } from './shape'
import type { Item } from './types'

interface FetchedResponse {
  ok: boolean
  status: number
  text(): Promise<string>
}
export type Fetcher = (url: string, init: { headers: Record<string, string> }) => Promise<FetchedResponse>
export interface Breach {
  name: string
  title: string
  domain: string
  date: string
  dataClasses: string[]
}
const HIBP = 'Have I Been Pwned'
const RANGE_URL = 'https://api.pwnedpasswords.com/range/'
const BREACHED_ACCOUNT_URL = 'https://haveibeenpwned.com/api/v3/breachedaccount/'
const PREFIX = 5
const LANES = 4
async function sha1Hex(text: string): Promise<string> {
  return hexOf(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-1', utf8(text)))).toUpperCase()
}
async function answerOf(url: string, headers: Record<string, string>, fetcher: Fetcher): Promise<string | null> {
  const response = await fetcher(url, { headers }).catch(() => {
    throw new Error(`Could not reach ${new URL(url).host}.`)
  })
  if (response.ok) return await response.text()
  if (response.status === 404 && url.startsWith(BREACHED_ACCOUNT_URL)) return null
  if (response.status === 429) throw new Error(`${HIBP} asks to wait before asking again.`)
  if (response.status === 401) throw new Error(`${HIBP} did not take the API key.`)
  throw new Error(`${HIBP} answered ${String(response.status)}.`)
}
async function pwnedSuffixes(prefix: string, fetcher: Fetcher): Promise<Set<string>> {
  const body = (await answerOf(`${RANGE_URL}${prefix}`, { 'Add-Padding': 'true' }, fetcher)) ?? ''
  const known = body.matchAll(/^([0-9A-F]{35}):0*[1-9]\d*\s*$/gim)
  return new Set(Array.from(known, ([, suffix = '']) => suffix.toUpperCase()))
}
export async function compromisedOf(items: readonly Item[], fetcher: Fetcher): Promise<Set<string>> {
  const byPrefix = new Map<string, { suffix: string; ids: string[] }[]>()
  for (const [password, ids] of idsByPassword(watchedLogins(items))) {
    const hash = await sha1Hex(password)
    const prefix = hash.slice(0, PREFIX)
    const wanted = byPrefix.get(prefix) ?? []
    wanted.push({ suffix: hash.slice(PREFIX), ids })
    byPrefix.set(prefix, wanted)
  }
  const compromised = new Set<string>()
  const asking = byPrefix.entries()
  const lane = async (): Promise<void> => {
    for (const [prefix, wanted] of asking) {
      const known = await pwnedSuffixes(prefix, fetcher)
      for (const { suffix, ids } of wanted) if (known.has(suffix)) for (const id of ids) compromised.add(id)
    }
  }
  await Promise.all(Array.from({ length: LANES }, lane))
  return compromised
}
function breachOf(value: unknown): Breach | null {
  const one = recordIn(value) ?? {}
  const text = (key: string): string => (typeof one[key] === 'string' ? one[key] : '')
  const name = text('Name')
  if (name === '') return null
  return {
    name,
    title: text('Title') || name,
    domain: text('Domain'),
    date: text('BreachDate'),
    dataClasses: Array.isArray(one.DataClasses)
      ? one.DataClasses.filter((c): c is string => typeof c === 'string')
      : [],
  }
}
export async function breachedAccount(email: string, apiKey: string, fetcher: Fetcher): Promise<Breach[]> {
  const url = `${BREACHED_ACCOUNT_URL}${encodeURIComponent(email.trim())}?truncateResponse=false`
  const answer = await answerOf(url, { 'hibp-api-key': apiKey, 'user-agent': 'Orden' }, fetcher)
  if (answer === null) return []
  const body = jsonIn(answer)
  if (!Array.isArray(body)) throw new Error(`${HIBP} answered something that is not a list.`)
  return body.map(breachOf).filter((one) => one !== null)
}
