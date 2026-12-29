import { mergedOn } from './merged-on'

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
export type InboxWords = Record<string, string>
export interface InboxChange {
  id: string
  fields: InboxFields
  stamps: InboxStamps
  base?: InboxWords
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
const STAMP_TIME = 9
const digits = (count: number, many: number): string =>
  Math.max(0, Math.floor(count)).toString(36).padStart(many, '0').slice(-many)
export function inboxStamp(at: number, count: number, device: string): string {
  return `${digits(at, STAMP_TIME)}-${digits(count, 4)}-${device}`
}
export function newer(stamp: string | undefined, than: string | undefined): boolean {
  if (stamp === undefined) return false
  if (than === undefined) return true
  return stamp > than
}
const whoseChange = (stamp: string): string => stamp.slice(STAMP_TIME)
function justAfter(stamps: readonly (string | undefined)[]): number {
  const times = stamps.map((one) => parseInt(one?.slice(0, STAMP_TIME) ?? '', 36))
  return times.reduce((most, at) => (at >= most ? at + 1 : most), 0)
}
const GIVEN = ['created', 'title', 'description']
export class InboxWriter {
  private readonly name = crypto.randomUUID().replace(/-/g, '').slice(0, 20)
  private last = 0
  private count = 0
  constructor(private readonly now: () => number) {}
  stamp(over: readonly (string | undefined)[], mends = false): string {
    this.count += 1
    const floor = justAfter(over)
    if (mends) return inboxStamp(floor, 0, digits(this.now(), STAMP_TIME) + digits(this.count, 3) + this.name)
    this.last = Math.max(this.last, this.now())
    return inboxStamp(Math.max(this.last, floor), this.count, this.name)
  }
  change(held: InboxHeld | null | undefined, id: string, fields: InboxFields, mends = false): InboxChange {
    const keys = Object.keys(fields)
    const over = keys.map((key) => held?.stamps[key])
    const stamp = this.stamp(over, mends)
    return { id, fields, stamps: Object.fromEntries(keys.map((key) => [key, stamp])) }
  }
  doneCopy(held: InboxHeld | null | undefined, id: string, fields: InboxFields): InboxChange {
    const over = held?.fields.gone === true ? GIVEN : ['created']
    const stamp = this.stamp(
      over.map((key) => held?.stamps[key]),
      true,
    )
    const given = GIVEN.filter((key) => key in fields).map((key) => [key, stamp] as const)
    const { stamps } = this.change(held, id, fields)
    return { id, fields, stamps: { ...stamps, ...Object.fromEntries(given) } }
  }
}
export function inboxChangeOf(value: unknown): InboxChange | null {
  if (!isRecord(value)) return null
  const { id, fields, stamps, base } = value
  if (typeof id !== 'string' || !INBOX_ID.test(id)) return null
  if (!isRecord(fields) || !isRecord(stamps)) return null
  const keys = Object.keys(fields)
  if (!keys.length || keys.length !== Object.keys(stamps).length) return null
  for (const key of keys) {
    if (!INBOX_FIELD.test(key) || !isValue(fields[key])) return null
    const stamp = stamps[key]
    if (typeof stamp !== 'string' || !INBOX_STAMP.test(stamp)) return null
  }
  const change: InboxChange = { id, fields: fields as InboxFields, stamps: stamps as InboxStamps }
  if (base !== undefined) {
    if (!isRecord(base) || bytesOf(JSON.stringify(base)) > MOST_INBOX_BYTES) return null
    if (Object.entries(base).some(([key, words]) => typeof words !== 'string' || !(key in fields))) return null
    change.base = base as InboxWords
  }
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
export const isInboxWords = (key: string): boolean => key === 'title' || key === 'description'
export const inboxWords = (fields: InboxFields): InboxWords =>
  Object.fromEntries(
    Object.entries(fields).filter((one): one is [string, string] => isInboxWords(one[0]) && typeof one[1] === 'string'),
  )
export function mergedWords(key: string, base: string, words: string, there: string): string {
  const both = mergedOn(base, words, there)
  return key === 'title' ? (both || words).replace(/\s*\n\s*/g, ' ') : both
}
function onHeld(held: InboxHeld, change: InboxChange): InboxChange {
  const [fields, stamps] = [{ ...change.fields }, { ...change.stamps }]
  for (const [key, base] of Object.entries(change.base ?? {})) {
    const [words, there, stamp, was] = [fields[key], held.fields[key], stamps[key], held.stamps[key]]
    if (typeof words !== 'string' || typeof there !== 'string' || !stamp || !was) continue
    if (whoseChange(stamp) === whoseChange(was)) continue
    const both = mergedWords(key, base, words, there)
    if (both === words && newer(stamp, was)) continue
    fields[key] = both
    stamps[key] = digits(justAfter([stamp, was]), STAMP_TIME) + whoseChange(stamp)
  }
  return { id: change.id, fields, stamps }
}
export function mergedInbox(held: InboxHeld | null, change: InboxChange): InboxHeld & { changed: boolean } {
  const both = held && change.base ? laterOf(held, onHeld(held, change)) : null
  return both && inboxFits({ id: change.id, ...both }) ? both : laterOf(held, change)
}
function laterOf(held: InboxHeld | null, change: InboxChange): InboxHeld & { changed: boolean } {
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
