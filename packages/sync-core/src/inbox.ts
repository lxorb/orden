const INBOX_ID = /^[A-Za-z0-9_-]{1,64}$/
const INBOX_FIELD = /^[a-z][A-Za-z0-9]{0,31}$/
const INBOX_STAMP = /^[0-9a-z]{9}-[0-9a-z]{4}-[A-Za-z0-9_-]{1,32}$/
export const MOST_INBOX_CHANGES = 200
export const INBOX_PAGE = 1000
export const MOST_INBOX_BYTES = 16_384
export const MOST_INBOX_ITEMS = 100_000
export type InboxValue = string | number | boolean | null | readonly string[]
export type InboxFields = Record<string, InboxValue>
export type InboxStamps = Record<string, string>
export interface InboxChange {
  id: string
  fields: InboxFields
  stamps: InboxStamps
}
export interface InboxItem extends InboxChange {
  seq: number
  at: number
}
export interface InboxPage {
  items: InboxItem[]
  cursor: number
  more: boolean
}
export interface InboxHeld {
  fields: InboxFields
  stamps: InboxStamps
}
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const bytesOf = (text: string): number => new TextEncoder().encode(text).length
const isValue = (value: unknown): value is InboxValue =>
  value === null ||
  typeof value === 'string' ||
  typeof value === 'boolean' ||
  (typeof value === 'number' && Number.isFinite(value)) ||
  (Array.isArray(value) && value.every((one) => typeof one === 'string'))
export function inboxStamp(at: number, count: number, device: string): string {
  const time = Math.max(0, Math.floor(at)).toString(36).padStart(9, '0').slice(-9)
  const step = Math.max(0, Math.floor(count)).toString(36).padStart(4, '0').slice(-4)
  return `${time}-${step}-${device}`
}
export function newer(stamp: string | undefined, than: string | undefined): boolean {
  if (stamp === undefined) return false
  if (than === undefined) return true
  return stamp > than
}
const STAMP_TIME = 9
function justAfter(stamps: readonly (string | undefined)[]): number {
  const times = stamps.map((one) => parseInt(one?.slice(0, STAMP_TIME) ?? '', 36))
  return times.reduce((most, at) => (at >= most ? at + 1 : most), 0)
}
export class InboxWriter {
  private readonly name = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  private last = 0
  private count = 0
  constructor(private readonly now: () => number) {}
  stamp(over: readonly (string | undefined)[], mends = false): string {
    this.count += 1
    const floor = justAfter(over)
    if (mends) return inboxStamp(floor, 0, `${this.count.toString(36)}-${this.name}`)
    this.last = Math.max(this.last, this.now())
    return inboxStamp(Math.max(this.last, floor), this.count, this.name)
  }
}
export function inboxChangeOf(value: unknown): InboxChange | null {
  if (!isRecord(value)) return null
  const { id, fields, stamps } = value
  if (typeof id !== 'string' || !INBOX_ID.test(id)) return null
  if (!isRecord(fields) || !isRecord(stamps)) return null
  const keys = Object.keys(fields)
  if (!keys.length || keys.length !== Object.keys(stamps).length) return null
  for (const key of keys) {
    if (!INBOX_FIELD.test(key) || !isValue(fields[key])) return null
    const stamp = stamps[key]
    if (typeof stamp !== 'string' || !INBOX_STAMP.test(stamp)) return null
  }
  const change = { id, fields: fields as InboxFields, stamps: stamps as InboxStamps }
  return inboxFits(change) ? change : null
}
export function inboxFits(change: InboxChange): boolean {
  const { id, fields, stamps } = change
  return bytesOf(JSON.stringify({ id, fields, stamps })) <= MOST_INBOX_BYTES
}
export function inboxChangesOf(body: unknown): InboxChange[] | null {
  if (!isRecord(body) || !Array.isArray(body.changes)) return null
  if (body.changes.length > MOST_INBOX_CHANGES) return null
  const out: InboxChange[] = []
  for (const one of body.changes as unknown[]) {
    const change = inboxChangeOf(one)
    if (!change) return null
    out.push(change)
  }
  return out
}
export function inboxPageOf(body: unknown): InboxPage | null {
  if (!isRecord(body) || !Array.isArray(body.items)) return null
  if (typeof body.cursor !== 'number' || !Number.isInteger(body.cursor)) return null
  const items: InboxItem[] = []
  for (const one of body.items as unknown[]) {
    const change = inboxChangeOf(one)
    if (!change || !isRecord(one) || typeof one.seq !== 'number' || typeof one.at !== 'number') {
      continue
    }
    items.push({ ...change, seq: one.seq, at: one.at })
  }
  return { items, cursor: body.cursor, more: body.more === true }
}
export function mergedInbox(
  held: InboxHeld | null,
  change: { fields: InboxFields; stamps: InboxStamps },
): InboxHeld & { changed: boolean } {
  const fields: InboxFields = { ...held?.fields }
  const stamps: InboxStamps = { ...held?.stamps }
  let changed = false
  for (const [key, value] of Object.entries(change.fields)) {
    const stamp = change.stamps[key]
    if (stamp === undefined) continue
    const outranks = stamp === stamps[key] && JSON.stringify(value) > JSON.stringify(fields[key])
    if (!outranks && !newer(stamp, stamps[key])) continue
    fields[key] = value
    stamps[key] = stamp
    changed = true
  }
  return { fields, stamps, changed }
}
