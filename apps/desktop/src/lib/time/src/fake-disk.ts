import type { TimeDisk } from './disk'
import { furthest, joined, keyOf, type Row } from './ledger'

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
