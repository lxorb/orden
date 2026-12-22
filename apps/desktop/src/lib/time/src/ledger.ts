import type { TimeChange, TimeEntry } from '@orden/sync-core'
type Value = Record<string, unknown> | null
export interface Row {
  kind: string
  id: string
  value: Value
  dirty: number
  at: number
}
export const unlike = (one: Value, other: Value): string[] =>
  Object.keys({ ...one, ...other }).filter((key) => JSON.stringify(one?.[key]) !== JSON.stringify(other?.[key]))
export function turned(now: Value, from: Value, to: Value): Value {
  const since = unlike(now, from)
  if (!since.length) return to
  if (!now || !from || !to) return now
  const back = unlike(from, to).filter((key) => !since.includes(key))
  return { ...now, ...Object.fromEntries(back.map((key) => [key, to[key]])) }
}
export type Heard = Pick<Row, 'kind' | 'id' | 'value' | 'at'>
const later = (one: Heard, other: Heard): boolean =>
  one.at !== other.at ? one.at > other.at : JSON.stringify(one.value) > JSON.stringify(other.value)
const keyOf = (kind: string, id: string) => `${kind}\u0000${id}`
export class Ledger {
  private readonly rows = new Map<string, Row>()
  private revision = 0
  constructor(rows: readonly Row[] = []) {
    for (const row of rows) {
      this.rows.set(keyOf(row.kind, row.id), row)
      this.revision = Math.max(this.revision, row.dirty)
    }
  }
  get(kind: string, id: string): Row | undefined {
    return this.rows.get(keyOf(kind, id))
  }
  live(kind: string): Row[] {
    return [...this.rows.values()].filter((row) => row.kind === kind && row.value !== null)
  }
  write(kind: string, id: string, value: Value, at: number): Row {
    this.revision += 1
    const row: Row = { kind, id, value, dirty: this.revision, at }
    this.rows.set(keyOf(kind, id), row)
    return row
  }
  pending(most: number, sendable: (row: Row) => boolean = () => true): Row[] {
    return [...this.rows.values()].filter((row) => row.dirty > 0 && sendable(row)).slice(0, most)
  }
  sent(rows: readonly Row[]): Row[] {
    const out: Row[] = []
    for (const row of rows) {
      const now = this.get(row.kind, row.id)
      if (now?.dirty !== row.dirty) continue
      const clean = { ...now, dirty: 0 }
      this.rows.set(keyOf(row.kind, row.id), clean)
      out.push(clean)
    }
    return out
  }
  heard(entries: readonly Heard[]): Row[] {
    const out: Row[] = []
    for (const entry of entries) {
      const own = this.get(entry.kind, entry.id)
      if (own && !later(entry, own)) continue
      const row: Row = {
        kind: entry.kind,
        id: entry.id,
        value: entry.value,
        dirty: 0,
        at: entry.at,
      }
      this.rows.set(keyOf(entry.kind, entry.id), row)
      out.push(row)
    }
    return out
  }
  pulled(entries: readonly TimeEntry[]): Row[] {
    const out: Row[] = []
    for (const entry of entries) {
      if ((this.get(entry.kind, entry.id)?.dirty ?? 0) > 0) continue
      const row: Row = {
        kind: entry.kind,
        id: entry.id,
        value: entry.value,
        dirty: 0,
        at: entry.at,
      }
      this.rows.set(keyOf(entry.kind, entry.id), row)
      out.push(row)
    }
    return out
  }
}
export const changeOf = (row: Row): TimeChange => ({ kind: row.kind, id: row.id, value: row.value })
