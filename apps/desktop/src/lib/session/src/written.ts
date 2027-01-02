import { ANSWERS_WITHIN, asked, heldDatabase } from '../../held-database/src/api'
import {
  isNumber,
  isRecord,
  isString,
  amend,
  log,
  parsed,
  type Recorded,
  recorded,
  type Share,
  shareTaken,
  storedText,
  quietly,
  wordsHash,
} from '../../platform/src/api'
import { isTabKind, TAB_KINDS } from '../../tab-kinds/src/api'
import { judged } from './places'
import type { Draft } from './session'
import { FIRST_SESSION, isSession, type SessionKey, sessionKeys, sessionOf, slotOf } from './slot'

export { judged }
const VERSION = 2
const SHORT = 100_000
const EARLIER = 'words'
const STORE = 'drafts'
const OWED = ''
type Words = Pick<
  Draft,
  'kind' | 'name' | 'path' | 'dirty' | 'space' | 'of' | 'lent' | 'seenIn' | 'doc' | 'base' | 'next' | 'unsent'
> & {
  share: Share
  at?: number
}
interface Owed {
  share: typeof OWED
  owed: string[]
  at?: number
}
interface Said {
  at: number
  key: SessionKey
  state: object
  words: Map<string, Words>
  given: Set<unknown>
  done: Promise<boolean>
}
const database = heldDatabase(
  'orden-unwritten',
  2,
  (request, before) => {
    const store = request.result.createObjectStore(STORE, { keyPath: ['session', 'share'] })
    const owed: string[] = []
    const each = before ? request.transaction?.objectStore(EARLIER).openCursor() : undefined
    if (!each) return
    each.onsuccess = () => {
      const at = each.result
      if (!at) {
        owe(store, FIRST_SESSION, owed)
        request.result.deleteObjectStore(EARLIER)
        return
      }
      const share = at.key
      if (isString(share) && share) {
        const draft = { kind: 'note', name: 'Untitled', path: null, dirty: true, ...(at.value as object) }
        store.put({ ...draft, session: FIRST_SESSION, share })
        owed.push(share)
      }
      at.continue()
    }
  },
  ANSWERS_WITHIN,
)
const owe = (store: IDBObjectStore, session: string, owed: Iterable<string>, at = 0) =>
  store.put({ session, share: OWED, owed: [...owed], at })
const rowsOf = (key: string) => IDBKeyRange.bound([key], [key, []])
let landed = new Map<string, Words | null>()
let landedAt = 0
const over = new Map<string, number>()
const saved = new Map<string, number>()
let newest: Said | null = null
const WRITES_OF_A_START = 2 ** 32
const nextStart = (one: number, other = 0) =>
  (Math.floor(Math.max(one, other) / WRITES_OF_A_START) + 1) * WRITES_OF_A_START
let count = 0
let turn: Promise<unknown> = Promise.resolve()
let refused = false
let blind = false
let onlyHere: ReadonlySet<string> = new Set()
const textsOf = ({ doc, base, next, unsent }: Words): (string | undefined)[] => [
  ...[doc, base, ...(next ?? [])],
  ...Object.values(unsent ?? {}),
]
const partsOf = (words: Words): unknown[] => {
  const { kind, name, path, dirty, space, of, lent, seenIn } = words
  return [kind, name, path, dirty, space, of, lent?.id, lent?.to, seenIn, ...textsOf(words)]
}
function same(one: Words | null | undefined, other: Words): boolean {
  if (!one) return false
  const [parts, others] = [partsOf(one), partsOf(other)]
  return parts.length === others.length && parts.every((part, at) => part === others[at])
}
const sizeOf = (words: Words) => textsOf(words).reduce((size, part = '') => size + part.length, 0)
function wordsOf(value: unknown): Words | null {
  if (!isRecord(value) || !isString(value.share) || !isString(value.doc)) return null
  if (
    !isTabKind(value.kind) ||
    !TAB_KINDS[value.kind].words ||
    (!value.doc && value.base === undefined && !value.unsent)
  )
    return null
  return value as unknown as Words
}
function rowOf(share: string): Words | null {
  const row = landed.get(share)
  return row && (row.at ?? 0) >= (saved.get(share) ?? 0) ? row : null
}
function copied(
  { kind, name, path, dirty, space, of, lent, seenIn, doc, base, next, unsent, share }: Words,
  at: number,
): Words {
  const apart = { lent: lent && { ...lent }, unsent: unsent && { ...unsent }, ...(seenIn && { seenIn }) }
  return { kind, name, path, dirty, space, of, doc, base, next, share, at, ...apart }
}
function writeDown({ at, key, state, words, given }: Said, quiet: boolean) {
  let whole = true
  const inside: Words[] = []
  const settled: string[] = []
  const naming = (_name: string, value: unknown): unknown => {
    if (value === settled) return [...landed.keys()].filter((share) => !words.has(share))
    const draft = wordsOf(value)
    if (!draft)
      return isRecord(value) && isString(value.share) && isString(value.name) ? { ...value, since: at } : value
    const { share } = draft
    if (!words.has(share)) words.set(share, copied(draft, at))
    const there = rowOf(share)
    const since = saved.get(share)
    if (!same(there, draft)) {
      const earlier = !refused && !onlyHere.has(share) && (there !== null || draft.path !== null)
      const apart = earlier && sizeOf(draft) > SHORT && same(words.get(share), draft)
      if (!apart && !given.has(value)) {
        inside.push(draft)
        return { ...draft, since }
      }
      whole = false
    }
    return { ...draft, doc: undefined, base: undefined, next: undefined, unsent: undefined, since }
  }
  const known = blind ? {} : { at, settled }
  const kept = amend(key, () => ({ version: VERSION, ...state, ...known }), { naming, quiet })
  if (kept) onlyHere = new Set(inside.map((one) => one.share))
  return { kept, sure: kept && whole, inside }
}
async function settle(said: Said, done: boolean): Promise<boolean> {
  if (said !== newest) return false
  const { key, words } = said
  const news = [...words.values()].filter((one) => !same(rowOf(one.share), one))
  const settled = [...landed.keys()].filter((share) => !words.has(share))
  if (done && !news.length && !settled.length) return true
  for (const { share } of news) landed.set(share, null)
  try {
    await database.within(STORE, 'readwrite', function* (store) {
      const was = yield* asked(store.get([key, OWED]) as IDBRequest<Owed | undefined>)
      for (const one of news) store.put({ ...one, session: key })
      const still = (was?.owed ?? []).filter((share) => !settled.includes(share))
      owe(store, key, new Set([...still, ...words.keys()]), said.at)
    })
    landed = new Map([...words].map(([share, one]) => [share, news.includes(one) ? one : (landed.get(share) ?? null)]))
    landedAt = said.at
    for (const share of settled) over.set(share, said.at)
    refused = false
  } catch (error) {
    if (!refused) log('error', `session: the store of unwritten words refused - ${String(error)}`)
    refused = true
  }
  for (;;) {
    const { kept, sure, inside } = writeDown(newest, false)
    const [longest] = inside.filter((one) => one.path !== null).sort((one, other) => sizeOf(other) - sizeOf(one))
    if (kept || !longest) return kept ? sure : comesBack(said)
    newest.given.add(longest)
  }
}
async function letGo(key: SessionKey): Promise<void> {
  const asked = [...over]
  if (!asked.length) return
  await recorded()
  turn = turn
    .then(async () => {
      const gone = asked.flatMap(([share, at]) => (over.get(share) === at && !landed.has(share) ? [share] : []))
      await database.within(STORE, 'readwrite', (store) => {
        for (const share of gone) store.delete([key, share])
      })
      for (const share of gone) over.delete(share)
    })
    .catch(quietly)
}
function comesBack({ key, words }: Said): boolean {
  const { drafts, judge } = named(key)
  const said = new Map(drafts.map((one) => [one.share, one]))
  return [...words.values()].every((one) => {
    const [mine, row] = [said.get(one.share), rowOf(one.share)]
    const { tab, row: fate } = judge(landedAt, mine, row, row !== null)
    if (tab === 'key' && mine?.doc !== undefined && same(mine, one)) return true
    return (tab === 'row' || tab === 'texts' || fate === 'apart') && same(row, one)
  })
}
export function writeSession(key: SessionKey, state: object): Promise<boolean> {
  const said: Said = { at: ++count, key, state, words: new Map(), given: new Set(), done: Promise.resolve(false) }
  newest = said
  const { sure, inside } = writeDown(said, true)
  for (const share of [...saved.keys(), ...landed.keys()]) if (!said.words.has(share)) saved.set(share, said.at)
  const settled = turn.then(() => settle(said, sure && !inside.length))
  turn = settled
  void settled.then((kept) => (kept ? letGo(key) : undefined)).catch(quietly)
  said.done = settled.then((own) => (newest && said !== newest ? newest.done : own))
  return sure ? Promise.resolve(true) : said.done
}
export async function goesDown(key: SessionKey, words: Words): Promise<void> {
  const { share } = words
  if (refused || (!(newest?.words ?? saved).has(share) && !landed.has(share))) return
  const row = { ...words, session: key, at: count + 0.5 }
  turn = turn
    .then(() => database.within(STORE, 'readwrite', (store) => store.put(row)))
    .then(() => landed.set(share, row))
    .catch((error: unknown) => {
      refused = true
      log('error', `session: words went to their file unrecorded - ${String(error)}`)
    })
  await turn
}
type Named = (Words | (Omit<Words, 'doc'> & { doc?: undefined })) & { since: number }
const EMPTY = { doc: '', base: undefined, next: undefined, unsent: undefined, dirty: false, share: undefined }
function named(key: string) {
  const drafts: Named[] = []
  const session = parsed(storedText(key), (_name, value: unknown) => {
    if (!isRecord(value) || !isString(value.share) || !isString(value.name)) return value
    const draft = Object.assign(value, { since: isNumber(value.since) ? value.since : 0 })
    drafts.push(draft as unknown as Named)
    return draft
  })
  const { at: said, settled: gone } = isRecord(session) ? session : {}
  const at = isNumber(said) ? said : null
  const settled: unknown[] = Array.isArray(gone) ? gone : []
  const judge = (storeAt: number, one: Named | undefined, row: Words | null | undefined, owed: boolean) =>
    judged({
      key: !one ? 'silent' : one.doc === undefined ? 'named' : 'words',
      knows: at === null ? 'no store' : at < storeAt ? 'less' : 'all',
      row: !row ? 'none' : (row.at ?? 0) < (one?.since ?? 0) ? 'before' : (row.at ?? 0) > (at ?? 0) ? 'after' : 'since',
      owed,
      settled: !!row && (at ?? 0) > storeAt && settled.includes(row.share),
      alike: !!row && one?.doc === row.doc && JSON.stringify(one.unsent) === JSON.stringify(row.unsent),
    })
  const filled = ({ rows, at, owed }: Pick<HeldWords, 'rows' | 'at' | 'owed'>) => {
    for (const one of drafts) {
      const row = rows.get(one.share)
      const { tab } = judge(at, one, row, owed.includes(one.share))
      if (tab === 'row') Object.assign(one, row)
      if (tab === 'texts' && row) {
        const { doc, base, next, unsent } = row
        Object.assign(one, { doc, base, next, unsent })
      }
      if (tab === 'empty') Object.assign(one, EMPTY)
    }
    return session
  }
  return { drafts, at, judge, waits: drafts.some((one) => one.doc === undefined), filled }
}
function* heldOf(store: IDBObjectStore, key: string, { drafts, judge }: ReturnType<typeof named>) {
  const all = (yield* asked(store.getAll(rowsOf(key)))) as (Words | Owed)[]
  const none: Owed = { share: OWED, owed: [] }
  const { owed: noted, at = 0 } = all.find((one) => 'owed' in one) ?? none
  const words = all.filter((one) => !('owed' in one)) as Words[]
  const owed = [...noted, ...words.filter((row) => (row.at ?? 0) > at).map(({ share }) => share)]
  const fated = words.map((row) => {
    const named = drafts.filter((one) => one.share === row.share)
    const fates = (named.length ? named : [undefined]).map((one) => judge(at, one, row, owed.includes(row.share)).row)
    return { row, fate: fates.find((one) => one === 'stays') ?? fates[0] }
  })
  const those = (...fates: unknown[]) => fated.filter(({ fate }) => fates.includes(fate)).map(({ row }) => row)
  return {
    rows: new Map(those('stays').map((one) => [one.share, one])),
    lost: those('apart'),
    unnamed: those('apart', 'goes'),
    owed,
    at,
    last: all.reduce((last, one) => Math.max(last, one.at ?? 0), 0),
  }
}
interface HeldWords {
  rows: ReadonlyMap<string, Words | null>
  lost: Words[]
  unnamed: Words[]
  owed: string[]
  at: number
  last: number
}
const UNREAD = { rows: new Map(), owed: [], at: 0 }
async function lostApart(key: string, { rows, lost, unnamed, at }: HeldWords): Promise<void> {
  if (!rows.size && !unnamed.length) return
  const left = sessionOf(Date.now())
  await database.within(STORE, 'readwrite', (store) => {
    for (const { share } of unnamed) store.delete([key, share])
    for (const one of lost) store.put({ ...one, session: left })
    const shares = lost.map(({ share }) => share)
    if (shares.length) owe(store, left, shares)
    owe(store, key, rows.keys(), at)
  })
}
async function readNow(key: string): Promise<void> {
  const session = parsed(storedText(key))
  if (!isSession(key) || !isRecord(session) || isNumber(session.at)) return
  amend(key, () => ({ ...session, at: count }), { quiet: true })
  await recorded()
}
export async function ownSession(key: string): Promise<unknown> {
  const session = named(key)
  count = nextStart(session.at ?? 0)
  blind = session.at === null
  onlyHere = new Set(session.drafts.filter((one) => one.doc).map((one) => one.share))
  for (const { share, since } of session.drafts) saved.set(share, since)
  const reading = database.within(STORE, 'readonly', (store) => heldOf(store, key, session))
  const known = reading.then((held) => {
    landed = held.rows
    landedAt = held.at
    count = nextStart(session.at ?? 0, held.last)
    blind = false
    return held
  })
  turn = known
    .then((held) => lostApart(key, held))
    .then(() => readNow(key))
    .catch((error: unknown) =>
      log('error', `session: unwritten words wait until their store can be used - ${String(error)}`),
    )
  return session.filled((await known.catch(quietly)) ?? UNREAD)
}
interface Left {
  session: unknown
  lost: readonly Words[]
  taken: (told: Recorded) => Promise<void>
}
export async function leftSession(key: string): Promise<Left> {
  const session = named(key)
  const { waits, filled } = session
  try {
    const held = await database.within(STORE, 'readonly', (store) => heldOf(store, key, session))
    const taken = () => database.within(STORE, 'readwrite', (store) => store.delete(rowsOf(key)))
    return { session: filled(held), lost: held.lost, taken }
  } catch (error) {
    if (waits) throw error
    return { session: filled(UNREAD), lost: [], taken: () => Promise.resolve() }
  }
}
export const takenAs = ({ share, kind, name, path, space, doc }: Partial<Draft>) =>
  shareTaken(share, wordsHash(JSON.stringify([kind, name, path, space, doc])))
export async function sharesHeld(asking: string = FIRST_SESSION): Promise<readonly string[]> {
  const rows = await database.within(STORE, 'readonly', (store) => store.getAll()).catch(quietly)
  const shares: unknown[] = []
  const before = (key: string) => (slotOf(key) ?? Infinity) < (slotOf(asking) ?? 0)
  const seen = (key: string) => (_name: string, value: unknown) => {
    if (isRecord(value)) shares.push(value.share, before(key) && isString(value.doc) && takenAs(value))
    return value
  }
  for (const row of (rows ?? []) as { session: string }[]) seen(row.session)('', row)
  for (const key of sessionKeys()) parsed(storedText(key), seen(key))
  return shares.filter(isString)
}
export async function keysLeft(mine: number): Promise<SessionKey[]> {
  await turn
  const rows = await database.within(STORE, 'readonly', (store) => store.getAllKeys()).catch(quietly)
  const keys = (rows ?? []).flatMap((one) =>
    Array.isArray(one) && isString(one[0]) && isSession(one[0]) ? [one[0]] : [],
  )
  return [...new Set([...sessionKeys(), ...keys])].filter((key) => slotOf(key) !== mine)
}
