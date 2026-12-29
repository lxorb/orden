import {
  MOST_TIME_ENTRIES,
  TIME_PAGE,
  timeChangesOf,
  type TimeChange,
  type TimeEntry,
  type TimePage,
} from '@orden/sync-core'
import type { Env } from '../../sync-server/src/api'
import { keptRoutes, numbered } from './kept'

interface Kept extends Omit<TimeEntry, 'value'> {
  value: string | null
}
const entryOf = ({ kind, id, value, seq, at }: Kept): TimeEntry => ({
  kind,
  id,
  value: value === null ? null : (JSON.parse(value) as Record<string, unknown>),
  seq,
  at,
})
const entries = numbered<Kept>({
  rows: 'time_entries',
  cursor: 'time_cursor',
  keys: ['kind', 'id'],
  fields: ['value'],
  most: MOST_TIME_ENTRIES,
  page: TIME_PAGE,
  moved: "kept.seq > json_extract(sent.value, '$.after')",
})
async function entriesSince(env: Env, userId: string, since: number): Promise<TimePage> {
  const { rows, ...page } = await entries.since(env, userId, since)
  return { entries: rows.map(entryOf), ...page }
}
async function written(env: Env, userId: string, changes: readonly TimeChange[], by: string) {
  const sent = changes.map((one) => ({ ...one, value: one.value === null ? null : JSON.stringify(one.value) }))
  const done = await entries.write(env, userId, sent, by)
  return done === 'full' ? done : { cursor: done.last, entries: done.lost.map(entryOf) }
}
export const time = keptRoutes({
  since: entriesSince,
  changesOf: timeChangesOf,
  write: written,
  notAChange: 'that is not a time record',
  tooMany: 'that is more time records than an account keeps',
})
