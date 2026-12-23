import { timeChangeOf, type TimeChange } from '@orden/sync-core'
type Value = Record<string, unknown> | null
export const SETTLED = 0
export const UNSENT = 1
export const SENT = 2
const SENT_BEFORE = 3
type Dirty = typeof SETTLED | typeof UNSENT | typeof SENT | typeof SENT_BEFORE
export interface Row {
  kind: string
  id: string
  value: Value
  dirty: Dirty
  at: number
}
export type Key = Pick<Row, 'kind' | 'id'>
export interface Reached {
  since: number
  cursor: number
}
export type Next = (was: Row | null, row: Row) => Row | null
export const changeOf = (row: Row): TimeChange => ({ kind: row.kind, id: row.id, value: row.value })
export const dirtyOf = (value: unknown): Dirty =>
  value === SENT || value === SENT_BEFORE ? value : typeof value === 'number' && value > 0 ? UNSENT : SETTLED
export const keyOf = ({ kind, id }: Key) => `${kind}\u0000${id}`
const saysTheSame = (one: Row, other: Row): boolean => JSON.stringify(one.value) === JSON.stringify(other.value)
export const alike = (one: Row, other: Row): boolean => one.at === other.at && saysTheSame(one, other)
export const written = (was: Row | null, row: Row): Row =>
  was?.dirty === SENT || was?.dirty === SENT_BEFORE ? { ...row, dirty: SENT_BEFORE } : row
export const carried: Next = (was, row) =>
  (was ? row.at > was.at : row.value !== null) ? written(was, { ...row, dirty: UNSENT }) : null
export const isWaiting = (row: Row): boolean => row.dirty !== SETTLED && timeChangeOf(changeOf(row)) !== null
export function claimed(was: Row | null, row: Row): Row {
  const now = was ?? row
  return now.dirty === UNSENT ? { ...now, dirty: SENT } : now
}
export const heard: Next = (was, row) =>
  (was?.dirty === UNSENT || was?.dirty === SENT_BEFORE) && !saysTheSame(was, row) ? null : row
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
    const row: Row = { kind, id, value, dirty: UNSENT, at }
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
