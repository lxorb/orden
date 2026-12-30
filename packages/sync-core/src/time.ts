import { bytesOf, changesIn, isRecord, pageIn } from './read'

export const TIME_KIND = /^[a-z]{1,16}$/
export const TIME_ID = /^[A-Za-z0-9_-]{1,64}$/
export const MOST_TIME_CHANGES = 200
export const TIME_PAGE = 1000
export const MOST_TIME_BYTES = 4096
export const MOST_TIME_ENTRIES = 200_000
export interface TimeChange {
  kind: string
  id: string
  value: Record<string, unknown> | null
  after?: number
}
export interface TimeEntry extends Omit<TimeChange, 'after'> {
  seq: number
  at: number
}
export interface TimePage {
  entries: TimeEntry[]
  cursor: number
  more: boolean
}
export function timeChangeOf(value: unknown): TimeChange | null {
  if (!isRecord(value)) return null
  const { kind, id } = value
  if (typeof kind !== 'string' || !TIME_KIND.test(kind)) return null
  if (typeof id !== 'string' || !TIME_ID.test(id)) return null
  const { after } = value
  if (after !== undefined && (typeof after !== 'number' || !Number.isInteger(after) || after < 0)) return null
  const held = value.value ?? null
  if (held !== null && (!isRecord(held) || bytesOf(JSON.stringify(held)) > MOST_TIME_BYTES)) return null
  return { kind, id, value: held, ...(after === undefined ? {} : { after }) }
}
export const timeChangesOf = (body: unknown): TimeChange[] | null => changesIn(body, timeChangeOf, MOST_TIME_CHANGES)
export function timePageOf(body: unknown): TimePage | null {
  const page = pageIn(body, 'entries', timeChangeOf)
  return page && { entries: page.read, cursor: page.cursor, more: page.more }
}
