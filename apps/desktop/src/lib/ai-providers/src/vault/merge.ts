import { isRecord, isString } from '../../../platform/src/api'
import { type Accounts, accountsIn, entries, type Entry, keyed, renamed } from '../accounts'
import { type Vendor, written } from '../accounts'
import { fingerprint } from './crypto'
import type { Removed } from './removed'

const WRITES = 100
export interface Contents {
  accounts: Accounts
  keys: Record<string, string>
  seen: Record<string, string>
}
export type Base = Contents
export interface Side {
  contents: Contents
  prints: Record<string, string>
}
export interface Merged {
  contents: Contents
  moved: Record<string, string>
}
const inOrder = (_: string, one: unknown) =>
  isRecord(one) ? Object.fromEntries(Object.entries(one).sort(([a], [b]) => (a < b ? -1 : 1))) : one
export const ordered = (value: unknown) => JSON.stringify(value, inOrder)
export const same = (a: unknown, b: unknown) => ordered(a) === ordered(b)
export const sameAddress = (a: Entry, b: Entry) => a.kind === b.kind && a.baseUrl === b.baseUrl
export const byId = (state: Accounts): Record<string, Entry> =>
  Object.fromEntries(entries(state).map((one) => [one.id, one]))
export function only<T>(record: Record<string, T>, fits: (id: string, one: T) => boolean): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([id, one]) => fits(id, one)))
}
export const without = <T>(record: Record<string, T>, ids: readonly string[]) => only(record, (id) => !ids.includes(id))
export function taking(state: Accounts, from: Record<string, Entry>, takes: (id: string) => boolean): Accounts {
  return accountsIn({ ...written(state), accounts: entries(state).map((one) => (takes(one.id) ? from[one.id] : one)) })
}
function mergedMap<T>(
  base: Record<string, unknown> | null,
  local: Record<string, T>,
  remote: Record<string, T>,
  gone: readonly string[],
  changed = (id: string) => !same(local[id], base?.[id]),
): Record<string, T> {
  const out: Record<string, T> = {}
  const ids = new Set([...Object.keys(remote), ...Object.keys(local)])
  for (const id of ids) {
    if (base && gone.includes(id)) continue
    const mine = local[id]
    const theirs = remote[id]
    const kept = !base || !(id in base) ? (theirs ?? mine) : mine !== undefined && changed(id) ? mine : theirs
    if (kept !== undefined) out[id] = kept
  }
  return out
}
function mergedValue<T>(base: T | undefined, local: T, remote: T): T {
  if (base === undefined) return remote
  return same(local, base) ? remote : local
}
export function mergedAccounts(
  base: Accounts | null,
  local: Accounts,
  remote: Accounts,
  gone: readonly string[],
): Accounts {
  const [was, here, there] = [base && byId(base), byId(local), byId(remote)]
  const merged = mergedMap(was, here, there, gone, (id) => id in there && !same(here[id], was?.[id]))
  const order = [...new Set([...Object.keys(there), ...Object.keys(here)])].filter((id) => id in merged)
  const lost = Object.keys(was ?? {}).some((id) => !(id in here) && !gone.includes(id))
  const chosen = base && lost ? base : local
  const records = (pick: (one: Accounts) => Record<string, Vendor>) => {
    const unset = Object.keys(base ? pick(base) : {}).filter((id) => !(id in pick(chosen)))
    return mergedMap(base && pick(base), pick(chosen), pick(remote), unset)
  }
  return accountsIn({
    accounts: order.map((id) => merged[id]),
    active: records((one) => one.active),
    defaultVendor: mergedValue<Vendor | undefined>(base?.defaultVendor, chosen.defaultVendor, remote.defaultVendor),
    uses: records((one) => one.uses),
  })
}
export function heldBack(to: Accounts, local: Accounts, was: Accounts | null, out: readonly string[]): Accounts {
  const [here, old] = [byId(local), was ? byId(was) : {}]
  const stays = (one: Entry) => out.includes(one.id) && !(here[one.id] && sameAddress(one, here[one.id] ?? one))
  return accountsIn({ ...to, accounts: entries(to).flatMap((one) => (stays(one) ? (old[one.id] ?? []) : one)) })
}
const moved = <T>(record: Record<string, T>, from: string, to: string): Record<string, T> =>
  from in record ? Object.fromEntries(Object.entries(record).map(([id, one]) => [id === from ? to : id, one])) : record
export async function freshFor(one: Entry, print: string | undefined, taken: ReadonlySet<string>): Promise<string> {
  for (let tries = 0; ; tries++) {
    const of = await fingerprint(JSON.stringify([one.kind, one.baseUrl, print, tries]))
    const id = `${String(one.kind)}-${of.slice(0, 12)}`
    if (!taken.has(id)) return id
  }
}
async function apart(
  base: Base | null,
  local: Side,
  remote: Side,
  unread: readonly string[],
): Promise<{ side: Side; moved: Record<string, string> }> {
  const agreed = base ? byId(base.accounts) : {}
  const there = byId(remote.contents.accounts)
  const taken = new Set([...Object.keys(agreed), ...Object.keys(there), ...Object.keys(byId(local.contents.accounts))])
  let side = local
  const moves: Record<string, string> = {}
  for (const mine of local.contents.accounts.accounts) {
    if (mine.id in agreed || !keyed(mine)) continue
    const print = local.prints[mine.id]
    const theirs = there[mine.id]
    const theirPrint = remote.prints[mine.id]
    if (theirs && sameAddress(mine, theirs) && (!print || !theirPrint || print === theirPrint)) continue
    if (unread.includes(mine.id)) continue
    const here = byId(side.contents.accounts)
    const twin = Object.values(there).find(
      (one) => !(one.id in here) && !(one.id in agreed) && sameAddress(mine, one) && remote.prints[one.id] === print,
    )
    if (!theirs && !twin) continue
    const id = twin?.id ?? (await freshFor(mine, print, taken))
    taken.add(id)
    moves[mine.id] = id
    const { contents, prints } = side
    side = {
      contents: {
        accounts: renamed(contents.accounts, mine.id, id),
        keys: moved(contents.keys, mine.id, id),
        seen: moved(contents.seen, mine.id, id),
      },
      prints: moved(prints, mine.id, id),
    }
  }
  return { side, moved: moves }
}
export async function merged(
  base: Base | null,
  mine: Side,
  remote: Side,
  removed: Removed,
  unread: readonly string[] = [],
): Promise<Merged> {
  const { side: local, moved: moves } = await apart(base, mine, remote, unread)
  const { contents: here, prints } = local
  const there = remote.contents
  const reached = (seen: Record<string, readonly string[]>) =>
    Object.keys(seen).filter((id) => !there.keys[id] || seen[id]?.includes(remote.prints[id] ?? ''))
  const gone = { accounts: reached(removed.accounts), keys: reached(removed.keys) }
  const [ours, theirs] = [byId(here.accounts), byId(there.accounts)]
  const typed = (id: string) => prints[id] !== base?.keys[id]
  const parted = (id: string) => !!ours[id] && !!theirs[id] && !sameAddress(ours[id], theirs[id])
  const theirSay = (id: string) => parted(id) && !here.keys[id] && !!there.keys[id] && !gone.keys.includes(id)
  const ourSay = (id: string) => parted(id) && !there.keys[id] && !!here.keys[id] && typed(id)
  const accounts = mergedAccounts(
    base?.accounts ?? null,
    taking(here.accounts, theirs, theirSay),
    taking(there.accounts, ours, ourSay),
    gone.accounts,
  )
  const keys = mergedMap(base?.keys ?? null, here.keys, there.keys, gone.keys, typed)
  const seen = mergedMap(base?.seen ?? null, here.seen, there.seen, [])
  const ids = byId(accounts)
  const paired = Object.entries(keys).flatMap(([id, key]) => {
    const [one, mine] = [ids[id], ours[id]]
    const its = one && mine && parted(id) ? (sameAddress(one, mine) ? here : there).keys[id] : key
    return one && its ? [[id, its] as const] : []
  })
  const contents = { accounts, keys: Object.fromEntries(paired), seen: only(seen, (id) => id in ids) }
  return { contents, moved: moves }
}
export function baseOf({ accounts, seen }: Contents, prints: Record<string, string>): Base {
  return { accounts, keys: prints, seen }
}
const isTexts = (value: unknown): value is Record<string, string> =>
  isRecord(value) && Object.values(value).every(isString)
export function contentsIn(text: string): Contents & { writes: string[] } {
  const { accounts, keys, seen, writes } = JSON.parse(text) as Record<string, unknown>
  if (!isRecord(accounts) || !Array.isArray(accounts.accounts) || !isTexts(keys) || !isTexts(seen)) {
    throw new Error('the AI accounts of the account cannot be read')
  }
  return { accounts: accountsIn(accounts), keys, seen, writes: Array.isArray(writes) ? writes.filter(isString) : [] }
}
export function contentsText({ accounts, keys, seen }: Contents, writes: readonly string[]): string {
  return JSON.stringify({ accounts: written(accounts), keys, seen, writes: writes.slice(-WRITES) })
}
export function agrees(base: Base, contents: Contents, prints: Record<string, string>): boolean {
  return same(baseOf(contents, prints), base)
}
