import { TIME_PAGE, timeChangesOf, type TimeChange, type TimeEntry } from '@orden/sync-core'
import type { TimeDisk } from './disk'
import type { TimeServer } from './exchange'
import { furthest, joined, keyOf, type Row } from './ledger'

export class FakeTimeServer implements TimeServer {
  readonly entries = new Map<string, TimeEntry>()
  pushes = 0
  private next = 1
  pull(since: number) {
    const page = [...this.entries.values()].filter((one) => one.seq > since).sort((one, other) => one.seq - other.seq)
    const shown = page.slice(0, TIME_PAGE)
    return Promise.resolve({
      entries: shown.map((one) => ({ ...one })),
      cursor: shown.at(-1)?.seq ?? since,
      more: page.length > TIME_PAGE,
    })
  }
  push(changes: readonly TimeChange[]) {
    this.pushes += 1
    if (!timeChangesOf({ changes })) return Promise.reject(new Error('400: not a time change'))
    for (const change of changes) {
      this.entries.set(`${change.kind}:${change.id}`, { ...change, seq: this.next, at: this.next })
      this.next += 1
    }
    return Promise.resolve(true)
  }
}
export const OLD_SERVER: TimeServer = {
  pull: () => Promise.resolve(null),
  push: () => Promise.resolve(false),
}
export function memoryDisk(name: string): TimeDisk {
  const held = new Map<string, Row>()
  let at = 0
  return {
    name,
    rows: (only) => Promise.resolve(only ? only.flatMap((one) => held.get(keyOf(one)) ?? []) : [...held.values()]),
    put: (rows, reached) => {
      const kept = rows.map((row) => joined(held.get(keyOf(row)) ?? null, row))
      for (const row of kept) held.set(keyOf(row), row)
      if (reached) at = furthest(at, reached)
      return Promise.resolve(kept)
    },
    cursor: () => Promise.resolve(at),
    drop: () => Promise.resolve(),
    minutes: () => Promise.resolve([]),
    keepMinutes: () => Promise.resolve(),
    close: () => undefined,
  }
}
