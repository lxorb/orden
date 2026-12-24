import { mergedInbox, type InboxHeld } from '@orden/sync-core'
import type { Todo } from '../src/api'
import { alike, joined, type Kept, type TodoDisk, type TodoServer } from '../src/records'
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
    channel: () => null,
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
          held.rows.set(change.id, { fields: merged.fields, stamps: merged.stamps, seq: held.next })
          held.next += 1
        }
        return Promise.resolve(true)
      },
    }
  }
}
