import { TIME_PAGE, timeChangesOf, type TimeChange, type TimeEntry } from '@orden/sync-core'
import type { TimeStore } from '../src/api'

export type TimeServer = NonNullable<Parameters<TimeStore['opened']>[0]['server']>
export type TimeDisk = Awaited<ReturnType<NonNullable<ConstructorParameters<typeof TimeStore>[0]>>>
type Row = Awaited<ReturnType<TimeDisk['rows']>>[number]
const keyOf = ({ kind, id }: Pick<Row, 'kind' | 'id'>) => `${kind}:${id}`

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
    const entries = changes.flatMap(({ after = Infinity, ...change }) => {
      const key = keyOf(change)
      const seq = this.next++
      const stands = this.entries.get(key)
      if (stands && stands.seq > after) return [stands]
      this.entries.set(key, { ...change, seq, at: seq })
      return []
    })
    return Promise.resolve({ entries, cursor: this.next - 1, more: false })
  }
}
export const OLD_SERVER: TimeServer = {
  pull: () => Promise.resolve(null),
  push: () => Promise.resolve(null),
}
export function memoryDisk(): TimeDisk {
  const held = new Map<string, Row>()
  let at = 0
  return {
    rows: () => Promise.resolve([...held.values()]),
    put: (rows, next, reached = { since: at, cursor: at }) => {
      if (at === reached.since) at = reached.cursor
      const kept = rows.flatMap((row) => next(held.get(keyOf(row)) ?? null, row) ?? [])
      for (const row of kept) held.set(keyOf(row), row)
      return Promise.resolve(kept)
    },
    cursor: () => Promise.resolve(at),
    drop: () => Promise.resolve(),
    minutes: () => Promise.resolve([]),
    keepMinutes: () => Promise.resolve(),
    follow: (read) => ({ look: () => read().then(() => undefined), stop: () => undefined }),
    close: () => undefined,
  }
}
