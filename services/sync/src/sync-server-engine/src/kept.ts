import { Hono } from 'hono'
import {
  type App,
  cursorIn,
  type Env,
  NOT_AN_OBJECT,
  now,
  objectBody,
  TOO_MANY_CHANGES,
  within,
} from '../../sync-server/src/api'
import { deviceOf } from './sync2/device'

interface Numbered {
  rows: string
  cursor: string
  keys: readonly string[]
  fields: readonly string[]
  most: number
  page: number
  moved: string
}
const sentAs = (names: readonly string[]): string =>
  names.map((name) => `json_extract(sent.value, '$.${name}')`).join(', ')
export function numbered<Row extends { seq: number }>({ rows, cursor, keys, fields, most, page, moved }: Numbered) {
  const columns = [...keys, ...fields, 'seq', 'at'].map((name) => `kept.${name}`).join(', ')
  const same = `kept.user_id = ?1 and ${keys.map((key) => `kept.${key} = ${sentAs([key])}`).join(' and ')}`
  const seq = `(select next from ${cursor} where user_id = ?1) - json_array_length(?2) + sent.key`
  const room = `(select count(*) from ${rows} where user_id = ?1)
    + (select count(*) from (select distinct ${sentAs(keys)} from json_each(?2) as sent
                              where not exists (select 1 from ${rows} as kept where ${same}))) <= ${String(most)}`
  return {
    async since(env: Env, userId: string, since: number) {
      const { results } = await env.DB.prepare(
        `select ${columns} from ${rows} as kept where user_id = ? and seq > ? order by seq limit ?`,
      )
        .bind(userId, since, page + 1)
        .all<Row>()
      const shown = results.slice(0, page)
      return { rows: shown, cursor: shown.at(-1)?.seq ?? since, more: results.length > page }
    },
    async write(env: Env, userId: string, sent: readonly object[], by: string) {
      const asked = [userId, JSON.stringify(sent)]
      const results = await env.DB.batch([
        env.DB.prepare(`select ${room} as room`).bind(...asked),
        env.DB.prepare(
          `insert into ${cursor} (user_id, next) select ?1, json_array_length(?2) + 1 where ${room}
           on conflict(user_id) do update set next = next + json_array_length(?2)`,
        ).bind(...asked),
        env.DB.prepare(
          `insert into ${rows} (user_id, ${[...keys, ...fields].join(', ')}, seq, at, by)
           select ?1, ${sentAs([...keys, ...fields])}, ${seq}, ?3, ?4 from json_each(?2) as sent
            where ${room} and not exists (select 1 from ${rows} as kept where ${same} and ${moved})
           on conflict(user_id, ${keys.join(', ')}) do update
             set ${[...fields, 'seq', 'at', 'by'].map((name) => `${name} = excluded.${name}`).join(', ')}`,
        ).bind(...asked, now(), by),
        env.DB.prepare(
          `select ${columns} from json_each(?2) as sent cross join ${rows} as kept on ${same}
            where ${moved} and kept.seq <> ${seq}`,
        ).bind(...asked),
        env.DB.prepare(`select next - 1 as last from ${cursor} where user_id = ?1`).bind(userId),
      ])
      const [had, , , lost, end] = results as D1Result<Row & { room: number; last: number }>[]
      if (!had?.results[0]?.room) return 'full'
      return { last: end?.results[0]?.last ?? sent.length, lost: (lost?.results ?? []) as Row[] }
    },
  }
}
const BUSY = 'other changes kept arriving first, send these again'
export function keptRoutes<Change>(kept: {
  since(env: Env, userId: string, since: number): Promise<{ cursor: number; more: boolean }>
  changesOf(body: Record<string, unknown>): Change[] | null
  write(env: Env, user: string, changes: readonly Change[], by: string): Promise<{ cursor: number } | 'full' | 'busy'>
  notAChange: string
  tooMany: string
}): Hono<App> {
  const routes = new Hono<App>()
  routes.get('/', async (context) =>
    context.json(await kept.since(context.env, context.get('user').id, cursorIn(context.req.query('since')))),
  )
  routes.post('/', async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const changes = kept.changesOf(body)
    if (!changes) return context.json({ error: kept.notAChange }, 400)
    const user = context.get('user').id
    if (!changes.length) return context.json({ cursor: 0 })
    if (!(await within(context.env, 'tree-ops', user))) return context.json({ error: TOO_MANY_CHANGES }, 429)
    const answer = await kept.write(context.env, user, changes, await deviceOf(context))
    if (answer === 'busy') return context.json({ error: BUSY }, 503, { 'retry-after': '1' })
    return answer === 'full' ? context.json({ error: kept.tooMany }, 413) : context.json(answer)
  })
  return routes
}
