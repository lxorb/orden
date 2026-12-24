import { isDesktop, isRecord, isString, parsed, storedText } from '../../../platform/src/api'
import { type Account, type Accounts, accountsIn, entries, type Entry, merged } from '../accounts'
import { NONE, renamed, written } from '../accounts'
import { isLocal, keyed } from '../kinds'
import { printIn } from './crypto'
import { type Base, byId, freshFor, mergedAccounts, only, ordered, same, sameAddress, taking } from './merge'
import { after, NOTHING, type Removed } from './removed'

export const SERVED = 'orden:ai-vault-account'
export const baseKey = (owner: string) => `orden:ai-accounts-base:${owner}`
export const DEVICE = ''
export interface Table {
  accounts: Accounts
  names: Record<string, string>
  logins: Record<string, string>
  base: Base | null
  sent: { write: string; base: Base } | null
  removed: Removed
}
export interface Shelf {
  owner: string
  tables: Record<string, Table>
  loose: readonly string[]
  came: Record<string, string>
}
export type Change = (shelf: Shelf) => Shelf
export type Edit = (table: Table, now: (id: string) => string) => Table
const EMPTY: Table = { accounts: NONE, names: {}, logins: {}, base: null, sent: null, removed: NOTHING }
export const tableOf = (shelf: Shelf, owner = shelf.owner): Table => shelf.tables[owner] ?? EMPTY
export function at(shelf: Shelf, whose: string, make: Edit): Shelf {
  const came = whose === DEVICE && shelf.owner !== DEVICE
  const owner = came ? shelf.owner : whose
  const table = make(tableOf(shelf, owner), (id) => (came ? shelf.came[id] : id) ?? id)
  return { ...shelf, tables: { ...shelf.tables, [owner]: table } }
}
export const named = (shelf: Shelf) =>
  Object.values(shelf.tables).flatMap(({ names, logins }) => [...Object.values(names), ...Object.values(logins)])
export const freshLogin = (kind: unknown) => `${String(kind)}/${crypto.randomUUID()}`
export const ownName = (login: string): string => login.slice(login.indexOf('/') + 1)
export const nameIn = (login: string): string | null => ownName(login) || null
export function loginsOf({ accounts, logins }: Table): Record<string, string> {
  const first = accounts.accounts.filter(({ kind, own }) => isLocal(kind) && !own)
  return { ...logins, ...Object.fromEntries(first.map(({ id, kind }) => [id, `${kind}/`])) }
}
function loginsFor(accounts: Accounts, held: (one: Entry) => string | undefined): Record<string, string> {
  const apart = (one: Entry) => isDesktop && (one.kind === 'chatgpt' || (one as Partial<Account>).own === true)
  const login = (one: Entry) => {
    const had = held(one)
    return had?.startsWith(`${String(one.kind)}/`) ? had : freshLogin(one.kind)
  }
  return Object.fromEntries(
    entries(accounts)
      .filter(apart)
      .map((one) => [one.id, login(one)]),
  )
}
export const EARLIER = 'chatgpt/refresh'
const earlierLoose = isDesktop ? [EARLIER] : []
const earlierLogins = (accounts: Accounts) =>
  loginsFor(accounts, ({ id, kind }) => (kind === 'chatgpt' ? EARLIER : `${String(kind)}/${id}`))
export function settled(before: Shelf, next: Shelf): Shelf {
  const tables: Record<string, Table> = {}
  for (const [owner, table] of Object.entries(next.tables)) {
    const ids = byId(table.accounts)
    const names = only(table.names, (id) => id in ids)
    const logins = loginsFor(table.accounts, ({ id }) => table.logins[id])
    const owes = [ids, table.removed.accounts, table.removed.keys].some((one) => Object.keys(one).length)
    if (owner === next.owner || owes) tables[owner] = { ...table, names, logins }
  }
  const used = new Set(named({ ...next, tables }))
  const loose = [...new Set([...next.loose, ...named(before)])].filter((name) => !used.has(name))
  return { ...next, tables, loose }
}
export function earlier(accounts: Accounts): Shelf {
  const owner = storedText(SERVED) ?? DEVICE
  const names = Object.fromEntries(
    entries(accounts)
      .filter(keyed)
      .map(({ id }) => [id, id]),
  )
  const base = parsed(storedText(baseKey(owner))) as Base | null
  const logins = earlierLogins(accounts)
  return { owner, tables: { [owner]: { ...EMPTY, accounts, names, logins, base } }, loose: earlierLoose, came: {} }
}
function tableIn(value: Record<string, unknown>): Table {
  const { names, logins, base, sent, removed } = value as Partial<Table>
  return {
    accounts: accountsIn(value),
    names: names ?? {},
    logins: logins ?? {},
    base: base ?? null,
    sent: sent ?? null,
    removed: removed ?? NOTHING,
  }
}
export function shelfIn(value: Record<string, unknown>): Shelf {
  const { owner, others, loose, came } = value
  if (!isString(owner)) return earlier(accountsIn(value))
  const mine = { logins: earlierLogins(accountsIn(value)), ...value }
  const tables = { ...(isRecord(others) ? others : {}), [owner]: mine }
  return {
    owner,
    tables: Object.fromEntries(
      Object.entries(tables).flatMap(([id, one]) => (isRecord(one) ? [[id, tableIn(one)]] : [])),
    ),
    loose: [...(Array.isArray(loose) ? loose.filter(isString) : []), ...('logins' in value ? [] : earlierLoose)],
    came: isRecord(came) ? (only(came, (_, to) => isString(to)) as Record<string, string>) : {},
  }
}
export function shelfText({ owner, tables, ...rings }: Shelf): string {
  const plain = ({ accounts, ...marks }: Table) => ({ ...written(accounts), ...marks })
  const { [owner]: mine = EMPTY, ...rest } = tables
  const others = Object.fromEntries(Object.entries(rest).map(([id, one]) => [id, plain(one)]))
  return ordered({ version: 1, ...plain(mine), owner, others, ...rings })
}
export function renamedIn(table: Table, moves: Record<string, string>): Table {
  const moved = (names: Record<string, string>) =>
    Object.fromEntries(Object.entries(names).map(([id, name]) => [moves[id] ?? id, name]))
  const accounts = Object.entries(moves).reduce((state, [from, to]) => renamed(state, from, to), table.accounts)
  return { ...table, accounts, names: moved(table.names), logins: moved(table.logins) }
}
export function joined(kept: Table, { accounts, names, logins }: Table): Table {
  if (!entries(kept.accounts).length) return { ...kept, accounts, names, logins }
  return {
    ...kept,
    accounts: merged(kept.accounts, accounts),
    names: { ...names, ...kept.names },
    logins: { ...logins, ...kept.logins },
  }
}
export async function clashes(shelf: Shelf, user: string): Promise<Record<string, string>> {
  const { accounts, base, sent, removed } = tableOf(shelf, user)
  const own = tableOf(shelf, DEVICE)
  const known = [accounts, base?.accounts, sent?.base.accounts].flatMap((one) => (one ? entries(one) : []))
  const theirs = new Set([...known.map(({ id }) => id), ...Object.keys({ ...removed.accounts, ...removed.keys })])
  const taken = new Set([...theirs, ...entries(own.accounts).map(({ id }) => id)])
  const moves: Record<string, string> = {}
  for (const one of own.accounts.accounts) {
    const name = own.names[one.id] ?? own.logins[one.id] ?? ''
    if (!(keyed(one) || name) || !theirs.has(one.id)) continue
    const id = await freshFor(one, printIn(name) ?? name, taken)
    taken.add(id)
    moves[one.id] = id
  }
  return moves
}
export function entered(shelf: Shelf, user: string, came: Record<string, string>): Shelf {
  if (shelf.owner === user) return shelf
  const own = renamedIn(tableOf(shelf, DEVICE), came)
  const tables = { ...shelf.tables, [DEVICE]: EMPTY, [user]: joined(tableOf(shelf, user), own) }
  return { ...shelf, owner: user, tables, came }
}
export function left(shelf: Shelf, user: string, keep: boolean): Shelf {
  const table = tableOf(shelf, user)
  const owner = shelf.owner === user ? DEVICE : shelf.owner
  const { base, sent, removed } = table
  const known = base ? byId(base.accounts) : {}
  const reached = (one: Entry) => {
    const name = table.names[one.id]
    return same(one, known[one.id]) && (name === undefined || printIn(name) === base?.keys[one.id])
  }
  const owed = entries(table.accounts).filter((one) => one.id in table.logins || !reached(one))
  const accounts = accountsIn({ ...written(table.accounts), accounts: owed })
  return {
    ...shelf,
    owner,
    tables: {
      ...shelf.tables,
      [DEVICE]: keep ? joined(tableOf(shelf, DEVICE), table) : tableOf(shelf, DEVICE),
      [user]: keep ? EMPTY : { ...table, accounts, removed: base || sent ? removed : NOTHING },
    },
  }
}
export function taken(
  now: Table,
  before: Table,
  to: Accounts,
  names: Record<string, string>,
  moves: Record<string, string>,
): Table {
  const [mine, was] = [renamedIn(now, moves), renamedIn(before, moves)]
  const [here, old, there] = [byId(mine.accounts), byId(was.accounts), byId(to)]
  const touched = (id: string) => {
    const [one, earlier] = [here[id], old[id]]
    return !!one && !(earlier && sameAddress(one, earlier) && mine.names[id] === was.names[id])
  }
  const gone = Object.keys(after(now.removed, before.removed).accounts)
  const accounts = mergedAccounts(was.accounts, mine.accounts, taking(to, here, touched), gone)
  const own = only(mine.names, (id) => touched(id) || !(id in there))
  return { ...mine, accounts, names: { ...own, ...only(names, (id) => !touched(id)) } }
}
