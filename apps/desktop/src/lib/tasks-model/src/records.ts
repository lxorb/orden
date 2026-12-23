import {
  inboxChangeOf,
  inboxStamp,
  mergedInbox,
  MOST_INBOX_CHANGES,
  type InboxChange,
  type InboxFields,
  type InboxHeld,
  type InboxPage,
  type InboxStamps,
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
function justAfter(stamp: string | undefined): number {
  if (stamp === undefined) return 0
  const at = parseInt(stamp.slice(0, STAMP_TIME), 36)
  return Number.isFinite(at) ? at + 1 : 0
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
  private stamp(over: readonly (string | undefined)[]): string {
    const floor = over.reduce((most, one) => Math.max(most, justAfter(one)), 0)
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
  async change(changes: readonly { id: string; fields: InboxFields }[]): Promise<void> {
    const touched = changes.map(({ id, fields }): Kept => {
      const was = this.held.get(id)
      const dirty = Object.keys(fields)
      const stamp = this.stamp(dirty.map((key) => was?.stamps[key]))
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
export class MemoryTodoDisk implements TodoDisk {
  private held = new Map<string, Kept>()
  private at = 0
  items(): Promise<Kept[]> {
    return Promise.resolve([...this.held.values()].map((one) => structuredClone(one)))
  }
  put(items: readonly Kept[], cursor = this.at): Promise<Kept[]> {
    this.at = cursor
    return Promise.resolve(
      items.map((item) => {
        const kept = joined(this.held.get(item.id), structuredClone(item))
        this.held.set(item.id, kept)
        return kept
      }),
    )
  }
  cursor(): Promise<number> {
    return Promise.resolve(this.at)
  }
  drop(items: readonly Kept[]): Promise<void> {
    for (const item of items) if (alike(this.held.get(item.id), item)) this.held.delete(item.id)
    return Promise.resolve()
  }
  close(): void {
    return undefined
  }
}
interface Row {
  fields: InboxFields
  stamps: InboxStamps
  seq: number
}
export class MemoryTodoServer {
  private users = new Map<string, { rows: Map<string, Row>; next: number }>()
  down = false
  private of(user: string) {
    const held = this.users.get(user) ?? { rows: new Map<string, Row>(), next: 1 }
    this.users.set(user, held)
    return held
  }
  forUser(user: string): TodoServer {
    return {
      pull: (since) => {
        if (this.down) return Promise.resolve(null)
        const held = this.of(user)
        const items = [...held.rows]
          .filter(([, row]) => row.seq > since)
          .sort((a, b) => a[1].seq - b[1].seq)
          .map(([id, row]) => ({ id, fields: row.fields, stamps: row.stamps, seq: row.seq, at: 0 }))
        return Promise.resolve({ items, cursor: held.next - 1, more: false })
      },
      push: (changes) => {
        if (this.down) return Promise.resolve(false)
        const held = this.of(user)
        for (const change of changes) {
          const was = held.rows.get(change.id) ?? null
          const merged = mergedInbox(was, change)
          held.rows.set(change.id, { fields: merged.fields, stamps: merged.stamps, seq: held.next })
          held.next += 1
        }
        return Promise.resolve(true)
      },
    }
  }
}
