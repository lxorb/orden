import type { TimeChange } from '@orden/sync-core'
type Value = Record<string, unknown> | null
export interface Row {
  kind: string
  id: string
  value: Value
  dirty: number
  at: number
}
export type Key = Pick<Row, 'kind' | 'id'>
export interface Reached {
  since: number
  cursor: number
}
export const keyOf = ({ kind, id }: Key) => `${kind}\u0000${id}`
export const alike = (one: Row, other: Row): boolean =>
  one.at === other.at && JSON.stringify(one.value) === JSON.stringify(other.value)
export const joined = (was: Row | null, row: Row): Row => (was?.dirty && !row.dirty && !alike(was, row) ? was : row)
export const furthest = (was: number, { since, cursor }: Reached): number => (was < since ? was : cursor)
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
    const row: Row = { kind, id, value, dirty: 1, at }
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
  pending(): Key[] {
    return [...this.held.values()].filter((row) => row.dirty > 0)
  }
}
export const changeOf = (row: Row): TimeChange => ({ kind: row.kind, id: row.id, value: row.value })
