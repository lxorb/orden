import {
  inboxChangeOf,
  InboxWriter,
  mergedInbox,
  MOST_INBOX_CHANGES,
  type InboxChange,
  type InboxFields,
  type InboxHeld,
  type InboxPage,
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
}
export type Judge = (was: Kept | null | undefined, item: Kept) => void
export interface TodoDisk {
  items(): Promise<Kept[]>
  put(items: readonly Kept[], judge: Judge | null, cursor?: number): Promise<Kept[]>
  cursor(): Promise<number>
  drop(items: readonly Kept[]): Promise<void>
  follow(read: () => Promise<unknown>): Following
  close(): void
}
export const alike = (one: Kept | null | undefined, other: Kept): boolean =>
  JSON.stringify(one) === JSON.stringify(other)
export function joined(was: Kept | null | undefined, item: Kept, judge: Judge | null): Kept {
  judge?.(was, item)
  if (!was) return item
  const { fields, stamps } = mergedInbox(was, item)
  const sent = (key: string) => {
    const told = [was, item].filter((one) => one.stamps[key] === stamps[key] && !one.dirty.includes(key))
    return told.length > 0 && told.every((one) => JSON.stringify(one.fields[key]) === JSON.stringify(fields[key]))
  }
  return { id: item.id, fields, stamps, dirty: Object.keys(stamps).filter((key) => !sent(key)) }
}
function readOver(memory: Kept, disk: Kept): Kept {
  const { fields, stamps } = mergedInbox(disk, memory)
  const holder = (key: string) => (disk.stamps[key] === stamps[key] ? disk : memory)
  return { id: disk.id, fields, stamps, dirty: Object.keys(stamps).filter((key) => holder(key).dirty.includes(key)) }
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
  private async land(...put: Parameters<TodoDisk['put']>): Promise<void> {
    this.take(await this.disk.put(...put))
  }
  async change(
    changes: readonly { id: string; fields: InboxFields }[],
    judge: Judge | null,
    mends = false,
  ): Promise<void> {
    const touched = changes.map(({ id, fields }): Kept => {
      const was = this.held.get(id)
      const dirty = Object.keys(fields)
      const over = dirty.map((key) => was?.stamps[key])
      const stamp = this.writer.stamp(over, mends)
      const stamps = Object.fromEntries(dirty.map((key) => [key, stamp]))
      return { id, fields, stamps, dirty }
    })
    const shown = touched.map((one) => joined(this.held.get(one.id), one, judge))
    for (const one of shown) this.held.set(one.id, one)
    this.told()
    await putOrBack(
      () => this.land(touched, judge),
      () => this.disk.items(),
      (onDisk) => {
        for (const one of touched) this.held.delete(one.id)
        this.take(onDisk)
        this.told()
      },
    )
  }
  async adopt(items: readonly Kept[]): Promise<void> {
    await this.land(
      items.map((one) => ({ ...one, dirty: Object.keys(one.fields) })),
      null,
    )
  }
  private async sending(): Promise<InboxChange[]> {
    return (await this.disk.items())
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
    for (let sending = await this.sending(); sending.length; sending = await this.sending()) {
      if (!(await server.push(sending))) return false
      await this.land(sending.map(onServer), null)
    }
    for (let page = 0; page < MOST_PAGES; page += 1) {
      const got = await server.pull(this.cursor)
      if (!got) return false
      await this.land(got.items.map(onServer), null, Math.max(this.cursor, got.cursor))
      this.cursor = Math.max(this.cursor, got.cursor)
      if (!got.more) break
    }
    return true
  }
}
