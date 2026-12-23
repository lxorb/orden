import { MOST_TIME_CHANGES, type TimeChange, type TimePage } from '@orden/sync-core'
import type { TimeDisk } from './disk'
import { changeOf, claimed, entered, heard, isWaiting, keyOf, type Row } from './ledger'

export interface TimeServer {
  pull(since: number): Promise<TimePage | null>
  push(changes: readonly TimeChange[]): Promise<TimePage | null>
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
    const cursor = Math.max(since, got.cursor)
    landed(await disk.put(got.entries.map(entered), heard, { since, cursor }))
    if (cursor > since) continue
    const waiting = pending(MOST_TIME_CHANGES)
    if (!waiting.length) return
    const now = await disk.put(waiting, claimed)
    landed(now)
    const sending = now.filter(isWaiting)
    if (!sending.length) continue
    const answer = await server.push(sending.map(changeOf))
    if (!answer) return
    const before = answer.cursor - sending.length
    const standing = new Map(answer.entries.map((one) => [keyOf(one), entered(one)]))
    const answered = sending.map((row, index) => standing.get(keyOf(row)) ?? { ...row, seq: before + index + 1 })
    const next = (was: Row | null, row: Row) => heard(was, row, standing.has(keyOf(row)))
    const moved = await disk.put(answered, next, before === since ? { since, cursor: answer.cursor } : undefined)
    if (!moved.length) return
    landed(moved)
  }
}
