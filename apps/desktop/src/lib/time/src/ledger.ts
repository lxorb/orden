import { unlike } from '@orden/contracts'
import { timeChangeOf, type TimeChange, type TimeEntry } from '@orden/sync-core'
import { Listed } from './listed.svelte'
import { type Activity, activityOf, goalOf, ruleOf, type Span, spanOf } from './records'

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
const byStart = (one: Span, other: Span) => one.start - other.start || one.id.localeCompare(other.id)
const byOrder = (one: Activity, other: Activity) => one.order - other.order || one.name.localeCompare(other.name)
const byId = (one: { id: string }, other: { id: string }) => (one.id < other.id ? 1 : -1)
export class Ledger {
  readonly listed = {
    activity: new Listed(activityOf, byOrder),
    span: new Listed(spanOf, byStart),
    rule: new Listed(ruleOf, byId),
    goal: new Listed(goalOf, byId),
    pref: new Listed((id, value) => ({ id, value }), byId),
  }
  private readonly held = new Map<string, Row>()
  private readonly waiting = new Map<string, Row>()
  get(kind: string, id: string): Row | undefined {
    return this.at(keyOf({ kind, id }))
  }
  private at(key: string): Row | undefined {
    return this.waiting.get(key) ?? this.held.get(key)
  }
  value(kind: string, id: string): Value {
    return this.get(kind, id)?.value ?? null
  }
  live(kind: string): { id: string; value: Record<string, unknown> }[] {
    return [...new Map([...this.held, ...this.waiting]).values()].flatMap(({ kind: its, id, value }) =>
      its === kind && value !== null ? [{ id, value }] : [],
    )
  }
  change(kind: string, id: string, value: Value, at: number): Row {
    return changedFrom(this.get(kind, id)?.value, { kind, id, value, at })
  }
  write(rows: readonly Row[]): void {
    this.put(rows, (key, row) => this.waiting.set(key, row))
  }
  unanswered(): Row[] {
    return [...this.waiting.values()]
  }
  answered(rows: readonly Row[]): void {
    this.put(rows, (key, row) => this.waiting.get(key) === row && this.waiting.delete(key))
  }
  take(onDisk: readonly Row[]): void {
    this.put(onDisk, (key, row) => this.held.set(key, row))
  }
  private put(rows: readonly Row[], set: (key: string, row: Row) => unknown): void {
    const moved = new Map<string, Map<string, Value>>()
    for (const row of rows) {
      const key = keyOf(row)
      const was = this.at(key)?.value ?? null
      set(key, row)
      const now = this.at(key)?.value ?? null
      if (was && now ? !unlike(was, now).length : was === now) continue
      const values = moved.get(row.kind) ?? new Map<string, Value>()
      moved.set(row.kind, values.set(row.id, now))
    }
    for (const [kind, listed] of Object.entries(this.listed)) {
      const values = moved.get(kind)
      if (values) listed.read(values)
    }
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
