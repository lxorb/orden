import { MOST_TIME_CHANGES, type TimeChange, type TimePage } from '@orden/sync-core'
import type { TimeDisk } from './disk'
import { changeOf, claimed, heard, isWaiting, type Row, SETTLED } from './ledger'

export interface TimeServer {
  pull(since: number): Promise<TimePage | null>
  push(changes: readonly TimeChange[]): Promise<number | null>
}
export async function exchange(
  disk: Pick<TimeDisk, 'put' | 'cursor'>,
  server: TimeServer,
  pending: (most: number) => readonly Row[],
  landed: (rows: readonly Row[]) => void,
): Promise<void> {
  for (;;) {
    const since = await disk.cursor()
    const got = await server.pull(since)
    if (!got) return
    const entries = got.entries.map(({ kind, id, value, at }): Row => ({ kind, id, value, dirty: SETTLED, at }))
    const cursor = Math.max(since, got.cursor)
    landed(await disk.put(entries, heard, { since, cursor }))
    if (cursor > since) continue
    const waiting = pending(MOST_TIME_CHANGES)
    if (!waiting.length) return
    const now = await disk.put(waiting, claimed, { since, cursor })
    landed(now)
    const sending = now.filter(isWaiting)
    const last = sending.length ? await server.push(sending.map(changeOf)) : since
    if (last === null) return
    const answered = sending.map((row): Row => ({ ...row, dirty: SETTLED }))
    if (last - sending.length === since) landed(await disk.put(answered, heard, { since, cursor: last }))
  }
}
