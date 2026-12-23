import { MOST_TIME_CHANGES, timeChangeOf, type TimeChange, type TimePage } from '@orden/sync-core'
import type { TimeDisk } from './disk'
import { changeOf, type Key, type Row } from './ledger'

export interface TimeServer {
  pull(since: number): Promise<TimePage | null>
  push(changes: readonly TimeChange[]): Promise<boolean>
}
const MOST_PAGES = 50
export async function exchange(
  disk: Pick<TimeDisk, 'rows' | 'put' | 'cursor'>,
  server: TimeServer,
  pending: () => readonly Key[],
  landed: (rows: readonly Row[]) => void,
): Promise<void> {
  for (;;) {
    const since = await disk.cursor()
    const sending = (await disk.rows(pending()))
      .filter((row) => row.dirty > 0 && timeChangeOf(changeOf(row)) !== null)
      .slice(0, MOST_TIME_CHANGES)
    if (!sending.length) break
    if (!(await server.push(sending.map(changeOf)))) return
    const sent = sending.map((row) => ({ ...row, dirty: 0 }))
    landed(await disk.put(sent, { since, cursor: since }))
  }
  for (let page = 0; page < MOST_PAGES; page += 1) {
    const since = await disk.cursor()
    const got = await server.pull(since)
    if (!got) return
    const entries = got.entries.map(({ kind, id, value, at }): Row => ({ kind, id, value, dirty: 0, at }))
    landed(await disk.put(entries, { since, cursor: Math.max(since, got.cursor) }))
    if (!got.more) return
  }
}
