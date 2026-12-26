import { type InboxChange, type InboxHeld, mergedInbox } from '@orden/sync-core'
import { followed, type Following } from '../../platform/src/api'
import type { Todo } from '../src/api'
import { alike, type Kept, leaving, type Step, type TodoDisk, type TodoServer } from '../src/records'
import { NO_LIST, type StoreWorld, TodoStore } from '../src/store.svelte'

export const todoOf = (over: Partial<Todo> = {}): Todo => ({
  id: 'x',
  title: 'a todo',
  description: '',
  labels: [],
  start: null,
  startTime: null,
  deadline: null,
  deadlineTime: null,
  priority: 0,
  done: false,
  doneAt: null,
  subtasks: [],
  repeat: null,
  order: 0,
  created: 0,
  ...over,
})
export function storeOn(disk: TodoDisk, world: Partial<StoreWorld> = {}): TodoStore {
  let tick = Date.parse('2026-11-14T12:00:00')
  return new TodoStore({
    started: () => Promise.resolve(),
    openDisk: () => Promise.resolve(disk),
    now: () => (tick += 1),
    ...world,
  })
}
export async function added(store: TodoStore, fields: Parameters<TodoStore['add']>[1]): Promise<Todo> {
  const made = await store.add(NO_LIST, fields)
  if (!made.ok) throw new Error(made.error.message)
  return made.value
}

export class MemoryTodoDisk implements TodoDisk {
  private held = new Map<string, Kept>()
  private at = 0
  private version = 0
  private readonly bells = new Set<() => void>()
  items(): Promise<Kept[]> {
    return Promise.resolve([...this.held.values()].map((one) => structuredClone(one)))
  }
  put(changes: readonly InboxChange[], step: Step, cursor = this.at): Promise<Kept[]> {
    const landed = changes.map((change) => step(this.held.get(change.id), structuredClone(change)))
    for (const kept of landed) this.held.set(kept.id, kept)
    this.at = cursor
    if (changes.length) this.version += 1
    if (changes.length) for (const ring of [...this.bells]) ring()
    return Promise.resolve(landed)
  }
  sending(): Promise<InboxChange[]> {
    const going = leaving([...this.held.values()])
    for (const one of going) this.held.set(one.id, one)
    return Promise.resolve(structuredClone(going.map((one) => one.sent)))
  }
  alone<T>(work: () => Promise<T>): Promise<T> {
    return work()
  }
  follow(read: () => Promise<unknown>, heard: (look: () => void) => void = (look) => look()): Following {
    const look = followed(() => Promise.resolve(this.version), read)
    const bell = () => heard(() => void look().catch(() => undefined))
    this.bells.add(bell)
    return { look, stop: () => this.bells.delete(bell) }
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
interface Row extends InboxHeld {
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
          if (!merged.changed) continue
          held.rows.set(change.id, { fields: merged.fields, stamps: merged.stamps, seq: held.next })
          held.next += 1
        }
        return Promise.resolve(true)
      },
    }
  }
}
