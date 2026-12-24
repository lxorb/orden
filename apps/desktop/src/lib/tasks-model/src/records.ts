import {
  inboxChangeOf,
  inboxStamp,
  mergedInbox,
  MOST_INBOX_CHANGES,
  type InboxChange,
  type InboxFields,
  type InboxHeld,
  type InboxPage,
} from '@orden/sync-core'
import { putOrBack } from '../../held-database/src/api'

export interface TodoServer {
  pull(since: number): Promise<InboxPage | null>
  push(changes: readonly InboxChange[]): Promise<boolean>
}
export interface Kept extends InboxHeld {
  id: string
  dirty: string[]
}
export interface TodoDisk {
  items(): Promise<Kept[]>
  put(items: readonly Kept[], cursor?: number): Promise<Kept[]>
  cursor(): Promise<number>
  drop(items: readonly Kept[]): Promise<void>
  close(): void
}
export const alike = (one: Kept | null | undefined, other: Kept): boolean =>
  JSON.stringify(one) === JSON.stringify(other)
export function joined(was: Kept | null | undefined, item: Kept): Kept {
  if (!was) return item
  const { fields, stamps } = mergedInbox(was, item)
  const sent = (key: string) => [was, item].some((one) => one.stamps[key] === stamps[key] && !one.dirty.includes(key))
  return { id: item.id, fields, stamps, dirty: Object.keys(stamps).filter((key) => !sent(key)) }
}
const MOST_PAGES = 50
const STAMP_TIME = 9
function justAfter(stamps: readonly (string | undefined)[]): number {
  const times = stamps.map((one) => parseInt(one?.slice(0, STAMP_TIME) ?? '', 36))
  return times.reduce((most, at) => (at >= most ? at + 1 : most), 0)
}
export class TodoRecords {
  private held = new Map<string, Kept>()
  private last = 0
  private count = 0
  private cursor = 0
  constructor(
    private readonly disk: TodoDisk,
    private readonly device: string,
    private readonly now: () => number,
    private readonly told: () => void = () => undefined,
    private readonly landed: () => void = () => undefined,
  ) {}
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
  private stamp(over: readonly (string | undefined)[]): string {
    const floor = justAfter(over)
    const at = this.now()
    if (floor > Math.max(at, this.last)) return inboxStamp(floor, 0, this.device)
    if (at > this.last) {
      this.last = at
      this.count = 0
    } else this.count += 1
    return inboxStamp(this.last, this.count, this.device)
  }
  private take(items: readonly Kept[]): void {
    let changed = false
    for (const one of items) {
      const was = this.held.get(one.id)
      const now = was ? joined(one, was) : one
      changed ||= !alike(was, now)
      this.held.set(one.id, now)
    }
    if (changed) this.told()
  }
  private async land(items: readonly Kept[], cursor?: number): Promise<void> {
    this.take(await this.disk.put(items, cursor))
    if (items.length) this.landed()
  }
  async change(changes: readonly { id: string; fields: InboxFields }[], mends = false): Promise<void> {
    const touched = changes.map(({ id, fields }): Kept => {
      const was = this.held.get(id)
      const dirty = Object.keys(fields)
      const over = dirty.map((key) => was?.stamps[key])
      const stamp = mends ? inboxStamp(justAfter(over), 0, this.device) : this.stamp(over)
      const kept = joined(was, { id, fields, stamps: Object.fromEntries(dirty.map((key) => [key, stamp])), dirty })
      this.held.set(id, kept)
      return kept
    })
    this.told()
    await putOrBack(
      () => this.land(touched),
      () => this.disk.items(),
      (onDisk) => {
        for (const one of touched) this.held.delete(one.id)
        this.take(onDisk)
        this.told()
      },
    )
  }
  async adopt(items: readonly Kept[]): Promise<void> {
    await this.land(items.map((one) => ({ ...one, dirty: Object.keys(one.fields) })))
  }
  private sending(): InboxChange[] {
    return [...this.held.values()]
      .flatMap(({ id, fields, stamps, dirty }) => {
        const only = <T>(of: Record<string, T>) =>
          Object.fromEntries(Object.entries(of).filter(([key]) => dirty.includes(key)))
        const change = dirty.length ? inboxChangeOf({ id, fields: only(fields), stamps: only(stamps) }) : null
        return change ? [change] : []
      })
      .slice(0, MOST_INBOX_CHANGES)
  }
  async exchange(server: TodoServer): Promise<boolean> {
    const onServer = ({ id, fields, stamps }: InboxChange): Kept => ({ id, fields, stamps, dirty: [] })
    for (let sending = this.sending(); sending.length; sending = this.sending()) {
      if (!(await server.push(sending))) return false
      await this.land(sending.map(onServer))
    }
    for (let page = 0; page < MOST_PAGES; page += 1) {
      const got = await server.pull(this.cursor)
      if (!got) return false
      await this.land(got.items.map(onServer), Math.max(this.cursor, got.cursor))
      this.cursor = Math.max(this.cursor, got.cursor)
      if (!got.more) break
    }
    return true
  }
}
