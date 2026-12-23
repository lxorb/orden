import {
  MOST_TIME_ENTRIES,
  TIME_PAGE,
  timeChangesOf,
  type TimeChange,
  type TimeEntry,
  type TimePage,
} from '@orden/sync-core'
import { type Env, now } from '../../sync-server/src/api'
import { keptRoutes, pageOf } from './kept'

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
async function entriesSince(env: Env, userId: string, since: number): Promise<TimePage> {
  const { results } = await env.DB.prepare(
    `select kind, id, value, seq, at from time_entries
      where user_id = ? and seq > ? order by seq limit ?`,
  )
    .bind(userId, since, TIME_PAGE + 1)
    .all<Kept>()
  const { rows, cursor, more } = pageOf(results, since, TIME_PAGE)
  return { entries: rows.map(entryOf), cursor, more }
}
function roomFor(user: string, sent: string, most: string): string {
  return `((select count(*) from time_entries where user_id = ${user})
          + (select count(*) from (select distinct json_extract(value, '$.kind') as kind,
                                                   json_extract(value, '$.id') as id
                                     from json_each(${sent})) as fresh
              where not exists (select 1 from time_entries as kept
                                 where kept.user_id = ${user}
                                   and kept.kind = fresh.kind and kept.id = fresh.id)) <= ${most})`
}
async function written(
  env: Env,
  userId: string,
  changes: readonly TimeChange[],
  by: string,
): Promise<{ cursor: number; entries: TimeEntry[] } | 'full'> {
  const many = changes.length
  const at = now()
  const rows = changes.map((one, index) => ({
    kind: one.kind,
    id: one.id,
    value: one.value === null ? null : JSON.stringify(one.value),
    seq: index,
    after: one.after ?? null,
  }))
  const sent = JSON.stringify(rows)
  const results = await env.DB.batch([
    env.DB.prepare(`select ${roomFor('?1', '?2', '?3')} as room`).bind(userId, sent, MOST_TIME_ENTRIES),
    env.DB.prepare(
      `insert into time_cursor (user_id, next) select ?1, ?2 + 1
        where ${roomFor('?1', '?3', '?4')}
       on conflict(user_id) do update set next = next + ?2`,
    ).bind(userId, many, sent, MOST_TIME_ENTRIES),
    env.DB.prepare(
      `insert into time_entries (user_id, kind, id, value, seq, at, by)
       select ?1, json_extract(value, '$.kind'), json_extract(value, '$.id'),
              json_extract(value, '$.value'),
              (select next from time_cursor where user_id = ?1) - ?4
                + json_extract(value, '$.seq'),
              ?5, ?2
         from json_each(?3) as fresh where ${roomFor('?1', '?3', '?6')}
          and not exists (select 1 from time_entries as kept
                           where kept.user_id = ?1
                             and kept.kind = json_extract(fresh.value, '$.kind')
                             and kept.id = json_extract(fresh.value, '$.id')
                             and kept.seq > json_extract(fresh.value, '$.after'))
       on conflict(user_id, kind, id) do update
         set value = excluded.value, seq = excluded.seq, at = excluded.at, by = excluded.by`,
    ).bind(userId, by, sent, many, at, MOST_TIME_ENTRIES),
    env.DB.prepare(
      `select kept.kind, kept.id, kept.value, kept.seq, kept.at
         from json_each(?2) as fresh
         join time_entries as kept on kept.user_id = ?1
          and kept.kind = json_extract(fresh.value, '$.kind') and kept.id = json_extract(fresh.value, '$.id')
        where json_extract(fresh.value, '$.after') is not null
          and kept.seq <> (select next from time_cursor where user_id = ?1) - ?3 + json_extract(fresh.value, '$.seq')`,
    ).bind(userId, sent, many),
    env.DB.prepare('select next - 1 as last from time_cursor where user_id = ?1').bind(userId),
  ])
  if (!(results[0]?.results[0] as { room?: number } | undefined)?.room) return 'full'
  return {
    cursor: (results.at(-1)?.results[0] as { last?: number } | undefined)?.last ?? many,
    entries: ((results[3]?.results ?? []) as Kept[]).map(entryOf),
  }
}
export const time = keptRoutes({
  since: entriesSince,
  changesOf: timeChangesOf,
  write: written,
  notAChange: 'that is not a time record',
  tooMany: 'that is more time records than an account keeps',
})
