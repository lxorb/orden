import {
  copyBase,
  inboxChangeOf,
  InboxWriter,
  isInboxWords,
  mergedInbox,
  MOST_INBOX_CHANGES,
  type InboxChange,
  type InboxFields,
  type InboxHeld,
  type InboxPage,
  type InboxWords,
  inboxWords,
  newer,
} from '@orden/sync-core'
import { putOrBack } from '../../held-database/src/api'
import type { Following } from '../../platform/src/api'

export interface TodoServer {
  pull(since: number): Promise<InboxPage | null>
  push(changes: readonly InboxChange[]): Promise<boolean>
}
export interface Kept extends InboxHeld {
  id: string
  dirty: string[]
  base: InboxWords
  sent: InboxChange | null
}
type Was = Kept | null | undefined
export type Judge = (was: Was, change: InboxChange) => void
export type Step = (was: Was, change: InboxChange) => Kept
interface Turn {
  readonly before: InboxFields | null
  readonly after: InboxFields
}
export type Turns = ReadonlyMap<string, Turn>
export const NO_TURNS: Turns = new Map()
export interface TodoDisk {
  items(): Promise<Kept[]>
  put(changes: readonly InboxChange[], step: Step, cursor?: number): Promise<Kept[]>
  sending(): Promise<InboxChange[]>
  alone<T>(work: () => Promise<T>): Promise<T>
  cursor(): Promise<number>
  drop(items: readonly Kept[]): Promise<void>
  follow(read: () => Promise<unknown>): Following
  close(): void
}
export const alike = (one: Kept | null | undefined, other: Kept): boolean =>
  JSON.stringify(one) === JSON.stringify(other)
const only = <T>(of: Record<string, T>, keys: readonly string[]): Record<string, T> =>
  Object.fromEntries(Object.entries(of).filter(([key]) => keys.includes(key)))
const firstOf = ({ id, fields, stamps, base = {} }: InboxChange, dirty: string[]): Kept => ({
  ...{ id, fields, stamps, dirty, base },
  sent: null,
})
export function written(was: Was, change: InboxChange): Kept {
  if (!was) return firstOf(change, Object.keys(change.fields))
  const { fields, stamps } = mergedInbox(was, change)
  const fresh = Object.keys(stamps).filter((key) => stamps[key] !== was.stamps[key] && !was.dirty.includes(key))
  const base = { ...was.base, ...only(inboxWords(was.fields), fresh) }
  return { ...was, fields, stamps, dirty: [...was.dirty, ...fresh], base }
}
function answered(was: Was, change: InboxChange): Kept {
  if (!was) return firstOf(change, [])
  if (JSON.stringify(was.sent?.stamps) !== JSON.stringify(change.stamps)) return was
  const dirty = was.dirty.filter((key) => was.stamps[key] !== change.stamps[key])
  return { ...was, dirty, base: only(was.base, dirty), sent: null }
}
export function pulled(was: Was, { id, fields: values, stamps: theirs }: InboxChange): Kept {
  if (!was) return firstOf({ id, fields: values, stamps: theirs }, [])
  const waits = (key: string) => isInboxWords(key) && was.dirty.includes(key) && theirs[key] !== was.stamps[key]
  const taken = Object.keys(theirs).filter((key) => !waits(key))
  const { fields, stamps } = mergedInbox(was, { id, fields: values, stamps: only(theirs, taken) })
  const dirty = Object.keys(stamps).filter((key) =>
    theirs[key] === stamps[key] ? JSON.stringify(values[key]) !== JSON.stringify(fields[key]) : was.dirty.includes(key),
  )
  return { ...was, fields, stamps, dirty, base: only(was.base, dirty) }
}
export function leaving(items: readonly Kept[]): (Kept & { sent: InboxChange })[] {
  const out = items.flatMap((one) => {
    const { id, fields, stamps, dirty, base, sent } = one
    if (sent) return [{ ...one, sent }]
    const next = inboxChangeOf({ id, fields: only(fields, dirty), stamps: only(stamps, dirty), base })
    return next ? [{ ...one, sent: next, base: { ...base, ...inboxWords(next.fields) } }] : []
  })
  return out.slice(0, MOST_INBOX_CHANGES)
}
function readOver(memory: Kept, disk: Kept): Kept {
  const { fields, stamps } = mergedInbox(disk, { ...memory, base: {} })
  const holder = (key: string) => (disk.stamps[key] === stamps[key] ? disk : memory)
  return { ...disk, fields, stamps, dirty: Object.keys(stamps).filter((key) => holder(key).dirty.includes(key)) }
}
const MOST_PAGES = 50
export class TodoRecords {
  private held = new Map<string, Kept>()
  private readonly writer: InboxWriter
  private cursor = 0
  constructor(
    private readonly disk: TodoDisk,
    now: () => number,
    private readonly told: () => void = () => undefined,
  ) {
    this.writer = new InboxWriter(now)
  }
  async load(): Promise<void> {
    const cursor = await this.disk.cursor()
    this.take(await this.disk.items())
    this.cursor = Math.max(this.cursor, cursor)
  }
  entries(): readonly { id: string; fields: InboxFields }[] {
    return [...this.held.values()].map(({ id, fields }) => ({ id, fields }))
  }
  fieldsOf(id: string): InboxFields | null {
    return this.held.get(id)?.fields ?? null
  }
  together(id: string, fields: readonly string[]): boolean {
    const stamps = this.held.get(id)?.stamps
    return new Set(fields.map((field) => stamps?.[field])).size === 1
  }
  private take(items: readonly Kept[]): void {
    let changed = false
    for (const one of items) {
      const was = this.held.get(one.id)
      const now = was ? readOver(was, one) : one
      changed ||= !alike(was, now)
      this.held.set(one.id, now)
    }
    if (changed) this.told()
  }
  private async land(...put: Parameters<TodoDisk['put']>): Promise<Kept[]> {
    const landed = await this.disk.put(...put)
    this.take(landed)
    return landed
  }
  async change(
    changes: readonly { id: string; fields: InboxFields; copyOf?: string }[],
    judge: Judge | null,
    mends = false,
  ): Promise<Turns> {
    const turns = new Map<string, Turn>()
    const touched = changes.map(({ id, fields, copyOf = '' }): InboxChange => {
      const was = this.held.get(id)
      const of = this.held.get(copyOf)
      const keys = Object.keys(fields)
      const over = keys.map((key) => was?.stamps[key])
      const stamp = this.writer.stamp(over, mends)
      const stamps = Object.fromEntries(keys.map((key) => [key, stamp]))
      return { id, fields, stamps, base: only(of ? copyBase(was, of) : inboxWords(was?.fields ?? {}), keys) }
    })
    const judged: Step = (was, change) => {
      judge?.(was, change)
      const now = written(was, change)
      turns.set(now.id, { before: was?.fields ?? null, after: now.fields })
      return now
    }
    const shown = touched.map((one) => judged(this.held.get(one.id), one))
    for (const one of shown) this.held.set(one.id, one)
    this.told()
    await putOrBack(
      () => this.land(touched, judged),
      () => this.disk.items(),
      (onDisk) => {
        for (const one of touched) this.held.delete(one.id)
        this.take(onDisk)
        this.told()
      },
    )
    return turns
  }
  async adopt(items: readonly Kept[]): Promise<void> {
    await this.land(
      items.map(({ id, fields, stamps }) => ({ id, fields, stamps })),
      written,
    )
  }
  exchange(server: TodoServer): Promise<boolean> {
    return this.disk.alone(() => this.exchanged(server))
  }
  private async exchanged(server: TodoServer): Promise<boolean> {
    for (let page = 0; page < MOST_PAGES; page += 1) {
      for (let sending = await this.disk.sending(); sending.length; sending = await this.disk.sending()) {
        if (!(await server.push(sending))) return false
        await this.land(sending, answered)
      }
      const got = await server.pull(this.cursor)
      if (!got) return false
      const landed = await this.land(got.items, pulled)
      const left = got.items.some(({ stamps }, at) =>
        Object.entries(stamps).some(([key, stamp]) => newer(stamp, landed[at]?.stamps[key])),
      )
      if (left) continue
      this.cursor = Math.max(this.cursor, got.cursor)
      await this.disk.put([], pulled, this.cursor)
      if (!got.more) break
    }
    return true
  }
}
