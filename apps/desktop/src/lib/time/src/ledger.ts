import { unlike } from '@orden/contracts'
import { timeChangeOf, type TimeChange, type TimeEntry } from '@orden/sync-core'
export type Value = Record<string, unknown> | null
type Own = readonly (Value | undefined)[]
export interface Row {
  kind: string
  id: string
  value: Value
  seq: number
  own: Own | null
  at: number
}
export type Key = Pick<Row, 'kind' | 'id'>
export interface Reached {
  since: number
  cursor: number
}
export type Next = (was: Row | null, row: Row) => Row | null
const RANGE = ['start', 'end']
export const changeOf = (row: Row): TimeChange => ({ kind: row.kind, id: row.id, value: row.value, after: row.seq })
export const entered = ({ kind, id, value, seq, at }: TimeEntry): Row => ({ kind, id, value, seq, own: null, at })
export const keyOf = ({ kind, id }: Key) => `${kind}\u0000${id}`
export const alike = (one: Row, other: Row): boolean => one.at === other.at && !unlike(one.value, other.value).length
export const changedFrom = (base: Value | undefined, row: Omit<Row, 'seq' | 'own'>): Row => ({
  ...row,
  seq: 0,
  own: [base],
})
const TAKEN_AWAY = ['']
function parts(one: Value, other: Value | undefined): string[] {
  if (!one && other === undefined) return TAKEN_AWAY
  const keys = unlike(one, other ?? null)
  return keys.some((key) => RANGE.includes(key)) ? [...new Set([...keys, ...RANGE])] : keys
}
const changed = (value: Value, known: Own): string[] => [...new Set(known.flatMap((one) => parts(value, one)))]
function merged(value: Value, known: Own, theirs: Value, turnedAway: boolean): Value {
  const mine = changed(value, known)
  if (!mine.length) return theirs
  if (!value) return null
  const unsent = turnedAway ? mine : parts(value, known.at(-1))
  if (!theirs) return unsent.length || known.includes(null) ? value : null
  const elsewhere = (key: string) => known.every((one) => parts(theirs, one).includes(key))
  const kept = mine.filter((key) => unsent.includes(key) || !elsewhere(key))
  const all = { ...theirs, ...Object.fromEntries(kept.map((key) => [key, value[key]])) }
  return Object.fromEntries(Object.entries(all).filter(([, held]) => held !== undefined))
}
const settled = (row: Row): Row => (row.own && !changed(row.value, row.own).length ? { ...row, own: null } : row)
export const written = (was: Row | null, row: Row): Row =>
  was
    ? settled({
        ...row,
        value: row.own ? merged(row.value, row.own, was.value, true) : row.value,
        seq: was.seq,
        own: was.own ?? [was.value],
      })
    : changedFrom(undefined, row)
export const carried: Next = (was, row) =>
  (was ? row.at > was.at : row.value !== null) ? written(was, changedFrom(was?.value, row)) : null
export const isWaiting = (row: Row): boolean => row.own !== null && timeChangeOf(changeOf(row)) !== null
export function claimed(was: Row | null, row: Row): Row {
  const now = was ?? row
  return now.own && parts(now.value, now.own.at(-1)).length ? { ...now, own: [...now.own, now.value] } : now
}
export function heard(was: Row | null, entry: Row, turnedAway = false): Row | null {
  if (was && entry.seq <= was.seq) return null
  if (!was?.own) return { ...entry, own: null }
  const value = merged(was.value, was.own, entry.value, turnedAway)
  return settled({ ...entry, value, own: [entry.value], at: was.at })
}
export class Ledger {
  private readonly held = new Map<string, Row>()
  private readonly waiting = new Map<string, Row>()
  get(kind: string, id: string): Row | undefined {
    const key = keyOf({ kind, id })
    return this.waiting.get(key) ?? this.held.get(key)
  }
  live(kind: string): { id: string; value: Record<string, unknown> }[] {
    return [...new Map([...this.held, ...this.waiting]).values()].flatMap(({ kind: its, id, value }) =>
      its === kind && value !== null ? [{ id, value }] : [],
    )
  }
  read<One>(kind: string, of: (id: string, value: Record<string, unknown>) => One | null): One[] {
    return this.live(kind)
      .map(({ id, value }) => of(id, value))
      .filter((one) => one !== null)
  }
  write(kind: string, id: string, value: Value, at: number): Row {
    const row = changedFrom(this.get(kind, id)?.value, { kind, id, value, at })
    this.waiting.set(keyOf(row), row)
    return row
  }
  unanswered(): Row[] {
    return [...this.waiting.values()]
  }
  answered(rows: readonly Row[]): void {
    for (const row of rows) if (this.waiting.get(keyOf(row)) === row) this.waiting.delete(keyOf(row))
  }
  take(onDisk: readonly Row[]): void {
    for (const row of onDisk) this.held.set(keyOf(row), row)
  }
  pending(most: number): Row[] {
    const out: Row[] = []
    for (const row of this.held.values()) {
      if (out.length === most) break
      if (isWaiting(row)) out.push(row)
    }
    return out
  }
}
