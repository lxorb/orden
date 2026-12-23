import { unawaited } from '@orden/contracts'
import { heldDatabase } from '../../held-database/src/api'
import { isRecord, isString, keepJson, locksWork, log, parsed, storedText } from '../../platform/src/api'
import type { Unsent } from '../../documents/src/api'
import { isTabKind, TAB_KINDS } from '../../tab-kinds/src/api'
import { sessionKeys, sessionOf } from './slot'

const VERSION = 2
const SHORT = 100_000
const DAY = 86_400_000
const STORE = 'words'
const SEEN = ''
interface Words {
  doc: string
  base?: string
  unsent?: Unsent
}
interface Pointer extends Record<string, unknown> {
  share: string
}
interface Said {
  key: string
  state: object
  words: Map<string, Words>
  given: Set<unknown>
  done: Promise<boolean>
}
const database = heldDatabase('orden-unwritten', 1, (request) => {
  request.result.createObjectStore(STORE)
})
const read = <Result>(request: IDBRequest<Result>): Promise<Result> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('the words could not be read'))
  })
let landed = new Map<string, Words>()
let newest: Said | null = null
let turn: Promise<unknown> = Promise.resolve()
let refused = false
const partsOf = ({ doc, base, unsent }: Words): (string | undefined)[] => [doc, base, ...Object.values(unsent ?? {})]
function same(one: Words | undefined, other: Words): boolean {
  if (!one) return false
  const [parts, others] = [partsOf(one), partsOf(other)]
  return parts.length === others.length && parts.every((part, at) => part === others[at])
}
const sizeOf = (words: Words) => partsOf(words).reduce((size, part = '') => size + part.length, 0)
function wordsOf(value: unknown): (Pointer & Words) | null {
  if (!isRecord(value) || !isString(value.share) || !isString(value.doc)) return null
  if (
    !isTabKind(value.kind) ||
    !TAB_KINDS[value.kind].words ||
    (!value.doc && value.base === undefined && !value.unsent)
  )
    return null
  return value as Pointer & Words
}
function writeDown({ key, state, words, given }: Said, quiet: boolean) {
  let whole = true
  const inside: (Pointer & Words)[] = []
  const naming = (_name: string, value: unknown): unknown => {
    const draft = wordsOf(value)
    if (!draft) return value
    const { share, doc, base, unsent } = draft
    const said = { doc, ...(base === undefined ? {} : { base }), ...(unsent ? { unsent: { ...unsent } } : {}) }
    if (!words.has(share)) words.set(share, said)
    const there = landed.get(share)
    if (!same(there, draft)) {
      const last = there && sizeOf(draft) > SHORT && same(words.get(share), draft)
      if (!last && !given.has(value)) {
        inside.push(draft)
        return value
      }
      whole = false
    }
    return { ...draft, doc: undefined, base: undefined, unsent: undefined }
  }
  const kept = keepJson(key, { version: VERSION, ...state }, naming, quiet)
  return { kept, sure: kept && whole, inside }
}
async function settle(said: Said, done: boolean): Promise<boolean> {
  if (said !== newest) return false
  const news = [...said.words].filter(([share, words]) => !same(landed.get(share), words))
  if (done && !news.length) return true
  for (const [share] of news) landed.delete(share)
  try {
    await database.landed(STORE, 'readwrite', (store) =>
      Promise.all(news.map(([share, words]) => read(store.put(words, share)))),
    )
    landed = new Map(said.words)
    refused = false
  } catch (error) {
    if (!refused) log('error', `session: the store of unwritten words refused - ${String(error)}`)
    refused = true
  }
  for (;;) {
    const { kept, sure, inside } = writeDown(newest, false)
    const [longest] = inside.filter((one) => one.path !== null).sort((one, other) => sizeOf(other) - sizeOf(one))
    if (kept || !longest) return sure
    newest.given.add(longest)
  }
}
export function writeSession(key: string, state: object): Promise<boolean> {
  const said: Said = { key, state, words: new Map(), given: new Set(), done: Promise.resolve(false) }
  newest = said
  const { sure, inside } = writeDown(said, true)
  const settled = turn.then(() => settle(said, sure && !inside.length))
  turn = settled
  said.done = settled.then((own) => (newest && said !== newest ? newest.done : own))
  return sure ? Promise.resolve(true) : said.done
}
function named(key: string): { session: unknown; pointers: Pointer[] } {
  const pointers: Pointer[] = []
  const session = parsed(storedText(key), (_name, value: unknown) => {
    if (isRecord(value) && isString(value.share) && isString(value.name) && value.doc === undefined)
      pointers.push(value as Pointer)
    return value
  })
  return { session, pointers }
}
export async function keptSession(key: string): Promise<unknown> {
  const { session, pointers } = named(key)
  if (!pointers.length) return session
  const rows = await database.landed(STORE, 'readonly', (store) =>
    Promise.all(pointers.map((one) => read(store.get(one.share) as IDBRequest<Words | undefined>))),
  )
  pointers.forEach((one, at) => Object.assign(one, rows[at] ?? { doc: '', dirty: false }))
  return session
}
async function sweep(): Promise<void> {
  const names = new Set<unknown>()
  for (const key of sessionKeys())
    parsed(storedText(key), (name, value: unknown) => {
      if (name === 'share') names.add(value)
      return value
    })
  if (!(await locksWork())) return
  await database.landed(STORE, 'readwrite', async (store) => {
    const now = Date.now()
    const seen = ((await read(store.get(SEEN))) ?? {}) as Record<string, number>
    const still: Record<string, number> = {}
    for (const share of (await read(store.getAllKeys())) as string[]) {
      if (share === SEEN) continue
      const at = names.has(share) ? now : (seen[share] ?? now)
      if (now - at > DAY) store.delete(share)
      else still[share] = at
    }
    store.put(still, SEEN)
  })
}
export async function ownSession(key: string): Promise<unknown> {
  try {
    const session = await keptSession(key)
    unawaited(sweep().catch(() => undefined))
    return session
  } catch (error) {
    log('error', `session: unwritten words wait until their store can be read - ${String(error)}`)
    const { session, pointers } = named(key)
    keepJson(sessionOf(Date.now()), { version: VERSION, closed: pointers.map((draft) => ({ draft })) })
    for (const one of pointers) Object.assign(one, { doc: '', dirty: false })
    return session
  }
}
