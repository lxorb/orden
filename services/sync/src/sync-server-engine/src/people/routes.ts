import { Hono } from 'hono'
import {
  type App,
  askHub,
  cleanPersonName,
  type Env,
  isHash,
  NAME_LIMIT,
  NOT_A_HASH,
  NOT_AN_OBJECT,
  now,
  objectBody,
  readBody,
  type User,
} from '../../../sync-server/src/api'
import { atLeast, spaceOf } from '../spaces/space'
import { noteUnusedBy } from '../unused'
import { letGo } from '../used'
import { type Avatar, avatarIn } from './avatar'
import {
  availabilityAfter,
  availabilityIn,
  AVATAR_BYTES,
  presentOwnProfile,
  presentProfile,
  PROFILE_COLUMNS,
  profileChanges,
  type ProfileRow,
} from './profile'
import { MOST_PEOPLE, seenAmong } from './seen'
import { profileTold } from './told'

export const people = new Hono<App>()
function idsIn(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((one) => one.trim())
    .filter((one) => one.length > 0 && one.length <= 64)
    .slice(0, MOST_PEOPLE)
}
export async function ownProfile(env: Env, userId: string): Promise<ProfileRow | null> {
  return env.DB.prepare(`select ${PROFILE_COLUMNS} from users u where u.id = ?`).bind(userId).first<ProfileRow>()
}
people.get('/people', async (context) => {
  const user = context.get('user')
  const at = now()
  const rows = await seenAmong(context.env, user, idsIn(context.req.query('ids')))
  return context.json({ people: rows.map((row) => presentProfile(row, row.state, at, user.id)) })
})
people.get('/presence', async (context) => {
  const user = context.get('user')
  const rows = await seenAmong(context.env, user, idsIn(context.req.query('ids')))
  const presence: Record<string, string> = {}
  for (const row of rows) presence[row.id] = presentProfile(row, row.state, 0, user.id).presence
  return context.json({ presence })
})
people.put('/me/profile', async (context) => {
  const user = context.get('user')
  const fields = await objectBody(context)
  if (!fields) return context.json({ error: NOT_AN_OBJECT }, 400)
  const read = profileChanges(fields)
  if ('problem' in read) return context.json({ error: read.problem }, 400)
  const { bio, zone, status } = read.changes
  const was = availabilityIn((await ownProfile(context.env, user.id))?.availability)
  const availability = availabilityAfter(was, read.changes)
  const changed = Object.entries({
    bio,
    zone,
    status: status ? JSON.stringify(status) : status,
    availability: availability === was ? undefined : availability,
  }).filter(([, value]) => value !== undefined)
  if (changed.length) {
    const sets = changed.map(([column]) => `${column} = ?`).join(', ')
    await context.env.DB.prepare(`update users set ${sets} where id = ?`)
      .bind(...changed.map(([, value]) => value), user.id)
      .run()
    await profileTold(context.env, user)
    await askHub(context.env, user.id, 'me').catch(() => null)
  }
  return context.json({ profile: await own(context.env, user) })
})
people.put('/me/avatar', async (context) => {
  const user = context.get('user')
  const body = await readBody(context)
  const small = body.text('s', 64)
  const large = body.text('l', 64)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isHash(small) || !isHash(large)) return context.json({ error: NOT_A_HASH }, 400)
  const { results } = await context.env.DB.prepare(
    `select hash from blobs
      where user_id = ? and hash in (?, ?) and type in ('image/webp', 'image/jpeg') and size <= ?`,
  )
    .bind(user.id, small, large, AVATAR_BYTES)
    .all<{ hash: string }>()
  const held = new Set(results.map((row) => row.hash))
  if (!held.has(small) || !held.has(large)) {
    return context.json({ error: 'upload both pictures first' }, 400)
  }
  await wear(context.env, user, { s: small, l: large })
  return context.json({ profile: await own(context.env, user) })
})
people.delete('/me/avatar', async (context) => {
  await wear(context.env, context.get('user'), null)
  return context.json({ profile: await own(context.env, context.get('user')) })
})
people.get('/spaces/:id/nicks', atLeast('read'), async (context) => {
  const space = spaceOf(context)
  const { results } = await context.env.DB.prepare('select user_id, nick from space_nicks where space_id = ? limit ?')
    .bind(space.id, MOST_PEOPLE)
    .all<{ user_id: string; nick: string }>()
  return context.json({ nicks: Object.fromEntries(results.map((row) => [row.user_id, row.nick])) })
})
people.put('/spaces/:id/nick', atLeast('read'), async (context) => {
  const user = context.get('user')
  const space = spaceOf(context)
  const body = await readBody(context)
  const given = body.text('nick', NAME_LIMIT * 8)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const nick = cleanPersonName(given ?? '')
  if (nick.length > NAME_LIMIT) {
    return context.json({ error: `use at most ${NAME_LIMIT} characters` }, 400)
  }
  if (nick) {
    await context.env.DB.prepare(
      `insert into space_nicks (space_id, user_id, nick) values (?, ?, ?)
       on conflict(space_id, user_id) do update set nick = excluded.nick`,
    )
      .bind(space.id, user.id, nick)
      .run()
  } else {
    await context.env.DB.prepare('delete from space_nicks where space_id = ? and user_id = ?')
      .bind(space.id, user.id)
      .run()
  }
  await profileTold(context.env, user, space.id)
  return context.json({ nick: nick || null })
})
async function wear(env: Env, user: User, face: Avatar | null): Promise<void> {
  const worn = avatarIn((await ownProfile(env, user.id))?.avatar ?? null)
  await env.DB.prepare('update users set avatar = ? where id = ?')
    .bind(face && JSON.stringify(face), user.id)
    .run()
  for (const hash of new Set(worn && [worn.s, worn.l])) {
    if (hash === face?.s || hash === face?.l) continue
    if (!(await letGo(env, user.id, hash, true))) await noteUnusedBy(env, user.id, [hash], now()).run()
  }
  await profileTold(env, user)
}
async function own(env: Env, user: User) {
  const row = await ownProfile(env, user.id)
  return row ? presentOwnProfile(row, now()) : null
}
