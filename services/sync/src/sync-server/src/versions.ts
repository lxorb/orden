import { bodyOf, forgetBodies, storedFirst } from './bodies'
import { among } from './bound'
import { byteLength, cleanPersonName, now, sha256 } from './crypto'
import { assetsNamedIn, picturesOf } from './pictures'
import type { Env, Note } from './types'

export const KEEP_DAYS = [30, 365] as const
export const KEEP_FOR = 30 * 24 * 60 * 60 * 1000
const VERSION_EVERY = 5 * 60 * 1000
const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR
const WEEK = 7 * DAY
const AFTER_A_MONTH = 30 * DAY
const AFTER_THREE = 90 * DAY
export const MOST_VERSION_BYTES = 2 * 1024 * 1024 * 1024
const ACCOUNTS_AT_ONCE = 20
const AT_ONCE = 400
const MOST_SHOWN = 300
export const MOST_KEPT = 1024
const DEVICE_LIMIT = 40
export interface Version {
  note_id: string
  at: number
  hash: string
  size: number
  by: string
}
export function presentVersion(version: Version) {
  return { at: version.at, size: version.size, by: version.by, hash: version.hash }
}
export function versionPerson(v: string): string {
  const token = `substr(${v}.device, 9)`
  const held = (table: string, kind: string) =>
    `(select user_id from ${table} where ${v}.device like '${kind}:%'
        and token_hash between ${token} and ${token} || 'g' limit 1)`
  return `coalesce((select id from users where id = ${v}.by),
                   (select id from guests where id = ${v}.by),
                   (select user_id from devices where id = ${v}.device),
                   (select id from guests where ${v}.device like 'guest:%' and id = substr(${v}.device, 7)),
                   ${held('mcp_tokens', 'program')}, ${held('sessions', 'session')})`
}
export function picturesOfVersion(content: string): string | null {
  try {
    return JSON.stringify([...picturesOf(content, true), ...assetsNamedIn(content)])
  } catch {
    return null
  }
}
export function deviceIn(header: string | undefined): string {
  const name = cleanPersonName(header ?? '')
  if (name.length <= DEVICE_LIMIT) return name
  const characters = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name)
  return Array.from(characters, (one) => one.segment)
    .slice(0, DEVICE_LIMIT)
    .join('')
}
const saysNow = (v: string) => `${v}.hash is (select hash from notes where id = ${v}.note_id)`
export function versionOf(
  env: Env,
  note: Pick<Note, 'id' | 'hash'>,
  content: string,
  person: string,
  device: string | null,
): D1PreparedStatement {
  return env.DB.prepare(
    `insert into note_versions (note_id, at, hash, size, by, device, pictures)
     select id, max(?3, coalesce((select max(at) from note_versions where note_id = ?1), 0) + 1), hash, size,
            ?4, ?5, ?6
       from notes
      where id = ?1 and hash = ?2
        and hash is not (select hash from note_versions where note_id = ?1 order by at desc limit 1)`,
  ).bind(note.id, note.hash, now(), person, device, picturesOfVersion(content))
}
export async function foldVersions(env: Env, noteId: string, device: string | null): Promise<void> {
  const { results: folded } = await env.DB.prepare(
    `delete from note_versions
      where note_id = ?1 and held = 0 and not ${saysNow('note_versions')}
        and at = (select at from note_versions where note_id = ?1 and device is ?2 order by at desc limit 1 offset 1)
        and at > (select max(at) from note_versions where note_id = ?1 and device is ?2) - ?3
        and (select max(before.at) from note_versions before
              where before.note_id = ?1 and before.at < note_versions.at) > at - ?3
      returning hash`,
  )
    .bind(noteId, device, VERSION_EVERY)
    .all<{ hash: string }>()
  if (folded[0]) await forgetBodies(env, [folded[0].hash])
  else await keepAtMost(env, noteId)
}
export async function versionsFit(env: Env, noteId: string, incoming: number): Promise<boolean> {
  const row = await env.DB.prepare(
    `select coalesce(sum(v.size), 0) as bytes
       from note_versions v
       join notes n on n.id = v.note_id
       join spaces s on s.id = n.space_id
      where s.user_id = (select s2.user_id from notes n2 join spaces s2 on s2.id = n2.space_id
                          where n2.id = ?1)`,
  )
    .bind(noteId)
    .first<{ bytes: number }>()
  return (row?.bytes ?? 0) + incoming <= MOST_VERSION_BYTES
}
export async function keepVersionNow(env: Env, noteId: string, content: string, person: string): Promise<void> {
  const hash = await sha256(content)
  await storedFirst(env, hash, content, () =>
    env.DB.prepare(
      `insert into note_versions (note_id, at, hash, size, by, held, pictures)
       select ?1, max(?2, coalesce(max(at), 0) + 1), ?3, ?4, ?5, 1, ?6 from note_versions where note_id = ?1`,
    )
      .bind(noteId, now(), hash, byteLength(content), person, picturesOfVersion(content))
      .run(),
  )
  await keepAtMost(env, noteId)
}
async function keepAtMost(env: Env, noteId: string): Promise<void> {
  const held = await env.DB.prepare('select count(*) as many from note_versions where note_id = ?')
    .bind(noteId)
    .first<{ many: number }>()
  let over = (held?.many ?? 0) - MOST_KEPT
  const freed: string[] = []
  const passes = [
    { close: VERSION_EVERY, held: 0 },
    { close: HOUR, held: 0 },
    { close: DAY, held: 0 },
    { close: WEEK, held: 0 },
    { close: null, held: 0 },
    { close: null, held: 1 },
  ]
  for (const pass of passes) {
    if (over <= 0) break
    const { results } = await env.DB.prepare(
      `delete from note_versions
        where note_id = ?1 and not ${saysNow('note_versions')}
          and at in (select at from (select at, held, lead(at) over (order by at) as next
                                       from note_versions where note_id = ?1)
                      where next is not null and held <= ?4
                        and (?3 is null or next - at < ?3)
                      order by at limit ?2)
        returning hash`,
    )
      .bind(noteId, over, pass.close, pass.held)
      .all<{ hash: string }>()
    over -= results.length
    freed.push(...results.map((one) => one.hash))
  }
  await forgetBodies(env, freed)
}
export async function versionsOf(env: Env, noteId: string): Promise<Version[]> {
  const { results } = await env.DB.prepare(
    `select v.note_id as note_id, v.at as at, v.hash as hash, v.size as size, coalesce(u.name, g.name, '') as by
       from (select v.*, ${versionPerson('v')} as person from note_versions v
              where v.note_id = ? order by v.at desc limit ?) v
       left join users u on u.id = v.person
       left join guests g on g.id = v.person
      order by v.at desc`,
  )
    .bind(noteId, MOST_SHOWN)
    .all<Version>()
  return results
}
export async function versionAt(env: Env, noteId: string, at: number): Promise<string | null> {
  const version = await env.DB.prepare('select hash from note_versions where note_id = ? and at = ?')
    .bind(noteId, at)
    .first<{ hash: string }>()
  return version && (await bodyOf(env, version.hash))
}
export async function saidOnce(env: Env, note: Pick<Note, 'id' | 'hash'>, hash: string): Promise<boolean> {
  if (note.hash === hash) return true
  const row = await env.DB.prepare('select 1 as one from note_versions where note_id = ? and hash = ? limit 1')
    .bind(note.id, hash)
    .first<{ one: number }>()
  return row !== null
}
export async function saidAs(env: Env, noteId: string, hash: string): Promise<string | null> {
  return (await saidOnce(env, { id: noteId, hash: '' }, hash)) ? await bodyOf(env, hash) : null
}
const HORIZON = "coalesce(json_extract(u.settings, '$.keepVersions'), ?2) * 86400000"
const SHELF = 'case when at < ?3 then ?4 when at < ?5 then ?6 else ?7 end'
export async function sweepVersions(env: Env, at: number): Promise<number> {
  const freed = new Set<string>()
  const old = await env.DB.prepare(
    `delete from note_versions
      where rowid in (
        select v.rowid from note_versions v
          join notes n on n.id = v.note_id
          join spaces s on s.id = n.space_id
          left join users u on u.id = s.user_id
         where v.at < ?1 - ${HORIZON} and not ${saysNow('v')}
         limit ?3
      )
      returning hash`,
  )
    .bind(at, KEEP_FOR / DAY, AT_ONCE)
    .all<{ hash: string }>()
  for (const row of old.results) freed.add(row.hash)
  const { results: busy } = await env.DB.prepare(
    'select note_id from note_versions where at < ? group by note_id having count(*) > 1 limit ?',
  )
    .bind(at - DAY, AT_ONCE)
    .all<{ note_id: string }>()
  for (const one of busy) {
    const thinned = await env.DB.prepare(
      `delete from note_versions
        where note_id = ?1 and at < ?2
          and held = 0 and not ${saysNow('note_versions')}
          and at not in (select max(at) from note_versions
                          where note_id = ?1 and at < ?2 and held = 0
                          group by ${SHELF}, cast(at / (${SHELF}) as integer))
        returning hash`,
    )
      .bind(one.note_id, at - DAY, at - AFTER_THREE, WEEK, at - AFTER_A_MONTH, DAY, HOUR)
      .all<{ hash: string }>()
    for (const row of thinned.results) freed.add(row.hash)
  }
  return (await forgetBodies(env, freed)) + (await capVersions(env))
}
async function capVersions(env: Env): Promise<number> {
  const { results: over } = await env.DB.prepare(
    `select s.user_id as user_id, sum(v.size) as bytes
       from note_versions v
       join notes n on n.id = v.note_id
       join spaces s on s.id = n.space_id
      group by s.user_id
     having bytes > ?1
      limit ?2`,
  )
    .bind(MOST_VERSION_BYTES, ACCOUNTS_AT_ONCE)
    .all<{ user_id: string; bytes: number }>()
  const freed = new Set<string>()
  for (const account of over) {
    let held = account.bytes
    for (let round = 0; round < 4 && held > MOST_VERSION_BYTES; round++) {
      const { results: oldest } = await env.DB.prepare(
        `select v.rowid as id, v.hash as hash, v.size as size
           from note_versions v
           join notes n on n.id = v.note_id
           join spaces s on s.id = n.space_id
          where s.user_id = ?1 and not ${saysNow('v')}
          order by v.at
          limit ?2`,
      )
        .bind(account.user_id, AT_ONCE)
        .all<{ id: number; hash: string; size: number }>()
      if (!oldest.length) break
      const going: number[] = []
      for (const row of oldest) {
        if (held <= MOST_VERSION_BYTES) break
        going.push(row.id)
        freed.add(row.hash)
        held -= row.size
      }
      if (!going.length) break
      await among(env, going, 'delete from note_versions where rowid in (select value from json_each(?1))')
    }
  }
  return await forgetBodies(env, freed)
}
export function forgetVersions(env: Env, noteId: string): D1PreparedStatement {
  return env.DB.prepare('delete from note_versions where note_id = ? returning hash').bind(noteId)
}
