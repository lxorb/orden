import { type Env, hooks, shutFor, type Space, under, type Variables } from '../../sync-server/src/api'
import { reachedNote } from './notes'
import { readSpaceFiles } from './spaces/files'

type Who = Variables['who']
const MOST_TRIED = 10
const MOST_RENDERED = 5
const SVG = 'image/svg+xml'
const heldBy = (user: string, space: string): string =>
  `(${user} = ${space}.user_id or exists (
     select 1 from space_members tied join users tied_user on tied_user.email = tied.email
      where tied.space_id = ${space}.id and tied.item = '' and tied_user.id = ${user}))`
const heldWithin = (user: string, space: string, note: string): string =>
  `exists (
     select 1 from space_members tied join users tied_user on tied_user.email = tied.email
      where tied.space_id = ${space}.id and tied.item <> '' and tied.role = 'write' and tied_user.id = ${user}
        and ${under('tied.space_id', 'tied.item', note)})`
const kept = (hash: string, held: string): string => `exists (select 1 from blobs b where b.hash = ${hash} and ${held})`
const homed = (space: string, hash: string): string =>
  `exists (select 1 from space_blobs home where home.space_id = ${space}.id and home.hash = ${hash})`
const vouched = (note: string, hash: string): string =>
  `exists (select 1 from vouched_pictures v where v.note_id = ${note} and v.hash = ${hash})`
export async function seesPicture(env: Env, who: Who, hash: string): Promise<boolean> {
  if (who.kind === 'user') {
    const own = await env.DB.prepare('select 1 as one from blobs where hash = ? and user_id = ? limit 1')
      .bind(hash, who.user.id)
      .first()
    if (own) return true
  }
  if (await isAFace(env, hash)) return true
  const reaches =
    who.kind === 'user'
      ? `(sp.user_id = ?2 or exists (select 1 from space_members r where r.space_id = sp.id and r.email = ?3))`
      : `exists (select 1 from guest_members r where r.space_id = sp.id and r.guest_id = ?2 and r.item <> '' and r.joined_at is not null)`
  const { results } = await env.DB.prepare(
    `select p.note_id as id, ${vouched('p.note_id', 'p.hash')} and ${kept('p.hash', heldBy('b.user_id', 'sp'))} as trusted
       from note_pictures p
       join notes n on n.id = p.note_id
       join spaces sp on sp.id = n.space_id and sp.deleted = 0
      where p.hash = ?1 and ${reaches} and ${homed('sp', 'p.hash')}
        and ${kept('p.hash', `(${heldBy('b.user_id', 'sp')} or ${heldWithin('b.user_id', 'sp', 'n.id')})`)}
      order by trusted desc
      limit ${MOST_TRIED}`,
  )
    .bind(hash, ...(who.kind === 'user' ? [who.user.id, who.user.email] : [who.guest.id]))
    .all<{ id: string; trusted: number }>()
  for (const one of results) {
    const found = await reachedNote(env, who, one.id)
    if (found && (!found.only || one.trusted === 1)) return true
  }
  return false
}
async function isAFace(env: Env, hash: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `select 1 as one from users where json_extract(avatar, '$.s') = ?1
     union all select 1 from users where json_extract(avatar, '$.l') = ?1 limit 1`,
  )
    .bind(hash)
    .first()
  return row !== null
}
export async function shownInPublic(env: Env, hash: string, type: string): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `select n.space_id, n.path, sp.user_id, sp.files from note_pictures p
       join published_notes pn on pn.note_id = p.note_id
       join notes n on n.id = p.note_id and n.space_id = pn.space_id and n.deleted = 0
       join spaces sp on sp.id = n.space_id and sp.deleted = 0
      where p.hash = ?1 and ${homed('sp', 'p.hash')} and ${vouched('p.note_id', 'p.hash')}
        and ${kept('p.hash', heldBy('b.user_id', 'sp'))}
      limit ${MOST_TRIED}`,
  )
    .bind(hash)
    .all<{ space_id: string; path: string; user_id: string; files: string }>()
  for (const one of results) {
    const shut = await shutFor(env, one.user_id)
    if (shut(one.space_id, one.path)) continue
    const at = await placesOf(env, one.space_id, one.files, hash)
    if (!at.length || at.some((path) => !shut(one.space_id, path))) return true
  }
  return type === SVG && (await drawnInPublic(env, hash))
}
async function placesOf(env: Env, spaceId: string, files: string, hash: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    "select path from notes where space_id = ? and hash = ? and kind = 'file' and deleted = 0 limit ?",
  )
    .bind(spaceId, hash, MOST_TRIED)
    .all<{ path: string }>()
  const beside = readSpaceFiles(files).filter((file) => file.hash === hash)
  return [...results.map((row) => row.path), ...beside.map((file) => file.path)]
}
async function drawnInPublic(env: Env, hash: string): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `select distinct sp.* from blobs b join spaces sp on sp.user_id = b.user_id and sp.deleted = 0
      where b.hash = ? and b.type = ? and exists (select 1 from published_notes pn where pn.space_id = sp.id)
      limit ${MOST_RENDERED}`,
  )
    .bind(hash, SVG)
    .all<Space>()
  for (const space of results) {
    if (await hooks().blog.publishesFile(env, space, { path: 'drawn.svg', hash })) return true
  }
  return false
}
