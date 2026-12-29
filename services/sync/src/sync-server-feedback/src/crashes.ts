import { Hono, type MiddlewareHandler } from 'hono'
import {
  type App,
  cursorIn,
  type Env,
  equals,
  jsonAtMost,
  listIn,
  machineOf,
  NOT_FOUND,
  now,
  objectBody,
  sha256,
  tokenIn,
  TRY_IN_AN_HOUR,
  within,
} from '../../sync-server/src/api'
import { crashReportOf, signatureOf, titleOf } from './crash-shape'

const MOST_BYTES = 128 * 1024
const KEPT = 90 * 24 * 60 * 60 * 1000
const BODIES_PER_GROUP = 50
const MOST_LISTED = 200
const LISTED = 50
export const crashes = new Hono<App>()
crashes.post('/', async (context) => {
  const env = context.env
  const machine = machineOf(context.req)
  const allowed =
    (await within(env, 'crash-from', machine && (await sha256(machine)))) && (await within(env, 'crashes', 'all'))
  if (!allowed) return context.json({ error: TRY_IN_AN_HOUR }, 429)
  const read = await jsonAtMost(context, MOST_BYTES, 'a report is at most 128 KB')
  if ('error' in read) return context.json(read, 400)
  const report = crashReportOf(read.sent)
  if (typeof report === 'string') return context.json({ error: report }, 400)
  const signature = await signatureOf(report)
  const at = now()
  await env.DB.batch([
    env.DB.prepare(
      `insert into crash_groups (signature, kind, title, first_at, last_at, count)
         select ?1, ?2, ?3, ?4, ?4, 1 where not exists (select 1 from crash_reports where id = ?5)
         on conflict(signature) do update set
           count = crash_groups.count + 1,
           last_at = max(crash_groups.last_at, excluded.last_at)`,
    ).bind(signature, report.kind, titleOf(report), at, report.id),
    env.DB.prepare(
      `insert or ignore into crash_reports (id, signature, kind, version, platform, created_at, body)
         values (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(report.id, signature, report.kind, report.app.version, report.system.os, at, JSON.stringify(report)),
    env.DB.prepare(
      `update crash_reports set body = null
         where signature = ?1 and body is not null and id not in (
           select id from crash_reports where signature = ?1 and body is not null
             order by created_at desc limit ?2)`,
    ).bind(signature, BODIES_PER_GROUP),
  ])
  return context.json({ ok: true, id: report.id })
})
const reader: MiddlewareHandler<App> = async (context, next) => {
  const kept = context.env.CRASH_READER_TOKEN
  const given = tokenIn(context.req.header('authorization'))
  if (!kept || !given || !equals(await sha256(given), await sha256(kept))) {
    return context.json({ error: NOT_FOUND }, 404)
  }
  await next()
}
function limitIn(given: string | undefined): number {
  const count = Number(given)
  return Number.isInteger(count) && count > 0 ? Math.min(count, MOST_LISTED) : LISTED
}
const REPORT = 'id, signature, kind, version, platform, created_at as receivedAt'
const among = (column: string) =>
  `(select json_group_array(distinct ${column}) from crash_reports where signature = g.signature)`
async function groupsOf(env: Env, which: string, ...given: (string | number)[]) {
  const { results } = await env.DB.prepare(
    `select g.signature, g.kind, g.title, g.first_at as firstAt, g.last_at as lastAt, g.count,
            ${among('version')} as versions, ${among('platform')} as platforms, g.issue_number as number, g.issue_url as url
       from crash_groups g ${which}`,
  )
    .bind(...given)
    .all<{ versions: string; platforms: string; number: number | null; url: string | null }>()
  return results.map(({ number, url, ...group }) => ({
    ...group,
    versions: listIn(group.versions)?.sort(),
    platforms: listIn(group.platforms)?.sort(),
    issue: number === null ? null : { number, url },
  }))
}
crashes.get('/groups', reader, async (context) => {
  const since = cursorIn(context.req.query('since'))
  const which = 'where g.last_at >= ? order by g.last_at desc limit ?'
  return context.json({ groups: await groupsOf(context.env, which, since, limitIn(context.req.query('limit'))) })
})
crashes.post('/groups/:signature/issue', reader, async (context) => {
  const signature = context.req.param('signature')
  const sent = await objectBody(context)
  const number = sent?.number
  const url = sent?.url
  if (typeof number !== 'number' || !Number.isInteger(number) || number <= 0) {
    return context.json({ error: 'number must be a whole number' }, 400)
  }
  if (typeof url !== 'string' || url.length > 300 || !/^https:\/\/\S+$/.test(url)) {
    return context.json({ error: 'url must be an https address' }, 400)
  }
  const changed = await context.env.DB.prepare(
    'update crash_groups set issue_number = ?, issue_url = ? where signature = ?',
  )
    .bind(number, url, signature)
    .run()
  if (!changed.meta.changes) return context.json({ error: NOT_FOUND }, 404)
  return context.json({ ok: true })
})
crashes.get('/', reader, async (context) => {
  const group = context.req.query('group')
  const { results } = await context.env.DB.prepare(
    `select ${REPORT} from crash_reports
       ${group ? 'where signature = ?2' : ''} order by created_at desc limit ?1`,
  )
    .bind(limitIn(context.req.query('limit')), ...(group ? [group] : []))
    .all()
  return context.json({ reports: results })
})
crashes.get('/:id', reader, async (context) => {
  const row = await context.env.DB.prepare(`select ${REPORT}, body from crash_reports where id = ?`)
    .bind(context.req.param('id'))
    .first<{ signature: string; body: string | null }>()
  if (!row) return context.json({ error: NOT_FOUND }, 404)
  const { body, ...report } = row
  const [group = null] = await groupsOf(context.env, 'where g.signature = ?', row.signature)
  return context.json({ ...report, report: body ? (JSON.parse(body) as unknown) : null, group })
})
export async function sweepCrashes(env: Env, at: number): Promise<void> {
  await env.DB.prepare('delete from crash_reports where created_at < ?')
    .bind(at - KEPT)
    .run()
}
