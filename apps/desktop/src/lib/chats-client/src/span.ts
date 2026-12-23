import type { Kept } from '@orden/chats'
import type { Change } from './engine'
import type { Filter } from './overlay'

export const MOST_HELD = 1000
export type Wrote = Extract<Change, { t: 'messages' }>
export interface Span {
  readonly rows: readonly Kept[]
  readonly atStart: boolean
  readonly atEnd: boolean
}
export const UNREAD: Span = { rows: [], atStart: false, atEnd: false }
export const firstOf = ({ rows }: Span): number | undefined => rows[0]?.message.seq
export const lastOf = ({ rows }: Span): number | undefined => rows.at(-1)?.message.seq
export function newestOf(span: Span): Span {
  return span.rows.length > MOST_HELD ? { ...span, rows: span.rows.slice(-MOST_HELD), atStart: false } : span
}
export function oldestOf(span: Span): Span {
  return span.rows.length > MOST_HELD ? { ...span, rows: span.rows.slice(0, MOST_HELD), atEnd: false } : span
}
export function taken(span: Span, { kept, gone }: Wrote, belongs: Filter): Span {
  const first = firstOf(span) ?? Infinity
  const last = lastOf(span) ?? -Infinity
  const within = (seq: number) => (seq > first && seq < last) || (span.atEnd && seq > last)
  const rows = new Map(span.rows.map((one) => [one.message.id, one]))
  let moved = false
  for (const id of gone) moved = rows.delete(id) || moved
  for (const one of kept) {
    const { id, seq } = one.message
    if (!belongs(one.message)) moved = rows.delete(id) || moved
    else if (rows.has(id) || within(seq)) {
      rows.set(id, one)
      moved = true
    }
  }
  return moved ? { ...span, rows: [...rows.values()].sort((a, b) => a.message.seq - b.message.seq) } : span
}
