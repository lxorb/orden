import { isRecord, isString, parsed, storedText } from '../../../platform/src/api'
import { type Accounts, accountsIn, entries, type Entry, keyed, merged, NONE, renamed, written } from '../accounts'
import { printIn } from './crypto'
import { type Base, byId, freshFor, mergedAccounts, only, ordered, same, sameAddress, taking } from './merge'
import { after, NOTHING, type Removed } from './removed'

export const SERVED = 'orden:ai-vault-account'
export const baseKey = (owner: string) => `orden:ai-accounts-base:${owner}`
export const DEVICE = ''
export interface Table {
  accounts: Accounts
  names: Record<string, string>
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
const EMPTY: Table = { accounts: NONE, names: {}, base: null, sent: null, removed: NOTHING }
export const tableOf = (shelf: Shelf, owner = shelf.owner): Table => shelf.tables[owner] ?? EMPTY
export function at(shelf: Shelf, whose: string, make: Edit): Shelf {
  const came = whose === DEVICE && shelf.owner !== DEVICE
  const owner = came ? shelf.owner : whose
  const table = make(tableOf(shelf, owner), (id) => (came ? shelf.came[id] : id) ?? id)
  return { ...shelf, tables: { ...shelf.tables, [owner]: table } }
}
export const named = (shelf: Shelf) => Object.values(shelf.tables).flatMap((one) => Object.values(one.names))
export function settled(before: Shelf, next: Shelf): Shelf {
  const tables: Record<string, Table> = {}
  for (const [owner, table] of Object.entries(next.tables)) {
    const ids = byId(table.accounts)
    const names = only(table.names, (id) => id in ids)
    const owes = [ids, table.removed.accounts, table.removed.keys].some((one) => Object.keys(one).length)
    if (owner === next.owner || owes) tables[owner] = { ...table, names }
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
  return { owner, tables: { [owner]: { ...EMPTY, accounts, names, base } }, loose: [], came: {} }
}
function tableIn(value: Record<string, unknown>): Table {
  const { names, base, sent, removed } = value as Partial<Table>
  return {
    accounts: accountsIn(value),
    names: names ?? {},
    base: base ?? null,
    sent: sent ?? null,
    removed: removed ?? NOTHING,
  }
}
export function shelfIn(value: Record<string, unknown>): Shelf {
  const { owner, others, loose, came } = value
  if (!isString(owner)) return earlier(accountsIn(value))
  const tables = { ...(isRecord(others) ? others : {}), [owner]: value }
  return {
    owner,
    tables: Object.fromEntries(
      Object.entries(tables).flatMap(([id, one]) => (isRecord(one) ? [[id, tableIn(one)]] : [])),
    ),
    loose: Array.isArray(loose) ? loose.filter(isString) : [],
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
  const names = Object.fromEntries(Object.entries(table.names).map(([id, name]) => [moves[id] ?? id, name]))
  const accounts = Object.entries(moves).reduce((state, [from, to]) => renamed(state, from, to), table.accounts)
  return { ...table, accounts, names }
}
export function joined(kept: Table, brought: Table): Table {
  if (!entries(kept.accounts).length) return { ...kept, accounts: brought.accounts, names: brought.names }
  const accounts = merged(kept.accounts, brought.accounts)
  return { ...kept, accounts, names: { ...brought.names, ...kept.names } }
}
export async function clashes(shelf: Shelf, user: string): Promise<Record<string, string>> {
  const { accounts, base, sent, removed } = tableOf(shelf, user)
  const own = tableOf(shelf, DEVICE)
  const known = [accounts, base?.accounts, sent?.base.accounts].flatMap((one) => (one ? entries(one) : []))
  const theirs = new Set([...known.map(({ id }) => id), ...Object.keys({ ...removed.accounts, ...removed.keys })])
  const taken = new Set([...theirs, ...entries(own.accounts).map(({ id }) => id)])
  const moves: Record<string, string> = {}
  for (const one of own.accounts.accounts) {
    if (!keyed(one) || !theirs.has(one.id)) continue
    const name = own.names[one.id] ?? ''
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
  const owed = entries(table.accounts).filter((one) => !reached(one))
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
  return { ...now, accounts, names: { ...own, ...only(names, (id) => !touched(id)) } }
}
