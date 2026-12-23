import { Hono } from 'hono'
import { type App, deviceIn, type Env, now, sessionIn } from '../../../sync-server/src/api'

export interface Hello {
  device: string
  name: string
  platform: string
  app: string
}
export function boundDevice(session: string, user: string, asked: string): string {
  return `(select d.id from devices d
            where d.session_id = ${session} and d.user_id = ${user} and d.revoked_at is null
            order by d.id = ${asked} desc limit 1)`
}
export async function deviceOfSession(
  env: Env,
  user: string,
  header: string | undefined,
  asked = '',
): Promise<string | null> {
  const row = await env.DB.prepare(
    `select ${boundDevice('(select id from sessions where token_hash = ?1)', '?2', '?3')} as id`,
  )
    .bind(await sessionIn(header), user, asked)
    .first<{ id: string | null }>()
  return row?.id ?? null
}
export async function register(env: Env, user: string, login: string, hello: Hello): Promise<boolean> {
  const wrote = await env.DB.prepare(
    `insert into devices (id, user_id, session_id, name, platform, app, created_at,
                          last_seen_at)
     select ?1, ?2, s.id, ?4, ?5, ?6, ?7, ?7
       from sessions s where s.token_hash = ?3 and s.user_id = ?2 and s.expires_at > ?7
     on conflict(id) do update set
       session_id = excluded.session_id, platform = excluded.platform, app = excluded.app,
       last_seen_at = excluded.last_seen_at, revoked_at = null
     where devices.user_id = excluded.user_id`,
  )
    .bind(hello.device, user, login, deviceIn(hello.name) || hello.platform, hello.platform, hello.app, now())
    .run()
  return wrote.meta.changes > 0
}
export async function markSeen(env: Env, user: string, device: string): Promise<void> {
  await env.DB.prepare('update devices set last_seen_at = ? where id = ? and user_id = ?')
    .bind(now(), device, user)
    .run()
}
export function endingDevices(env: Env, user: string, which: string, value: string): D1PreparedStatement[] {
  const bound = `user_id = ?1 and session_id in (select id from sessions where user_id = ?1 and ${which})`
  const theirs = ['web_keys', 'app_catalogues', 'push_targets'].map((table) =>
    env.DB.prepare(
      `delete from ${table} where user_id = ?1 and device_id in (select id from devices where ${bound})`,
    ).bind(user, value),
  )
  return [
    ...theirs,
    env.DB.prepare(`update devices set revoked_at = ?3, session_id = null where ${bound}`).bind(user, value, now()),
  ]
}
export const devices = new Hono<App>()
devices.get('/', async (context) => {
  const user = context.get('user')
  const mine = await sessionIn(context.req.header('authorization'))
  const { results } = await context.env.DB.prepare(
    `select d.id, d.name, d.platform, d.app, d.created_at, d.last_seen_at,
            (select 1 from sessions s where s.id = d.session_id and s.token_hash = ?2) as current
       from devices d
      where d.user_id = ?1 and d.revoked_at is null
      order by d.last_seen_at desc, d.created_at desc`,
  )
    .bind(user.id, mine)
    .all<{
      id: string
      name: string
      platform: string
      app: string | null
      created_at: number
      last_seen_at: number | null
      current: number | null
    }>()
  return context.json({
    devices: results.map((one) => ({
      id: one.id,
      name: one.name,
      platform: one.platform,
      app: one.app ?? '',
      createdAt: one.created_at,
      lastSeenAt: one.last_seen_at,
      current: one.current === 1,
    })),
  })
})
