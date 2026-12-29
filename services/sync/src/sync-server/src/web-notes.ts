import { kindOfName } from '@orden/sync-core'
import { among } from './bound'
import type { Shut } from './protected'
import type { Env, Whoever } from './types'

export const isWebNote = (note: { path: string; kind?: string | null }): boolean =>
  note.kind === 'url' || kindOfName(note.path) === 'url'
export const WEB_NOTE_UNSHARED = 'a web page keeps its own browser profile, so it cannot be shared or published'
export const webNoteIn = (n: string): string =>
  `(${n}.kind = 'url' or ${n}.path like '%.url' or ${n}.path like '%.webloc')`
export const makerOf = (n: string): string =>
  `coalesce(${n}.made_by, (select user_id from devices where id = ${n}.updated_by),
            (select user_id from spaces where id = ${n}.space_id))`
export const keptFrom = (n: string, who: string): string => `(${webNoteIn(n)} and ${makerOf(n)} is not ${who})`
export const whoIs = (who: Whoever): string => (who.kind === 'user' ? who.user.id : who.guest.id)
export const personOf = (who: Whoever) => `${who.kind}:${whoIs(who)}` as const
export async function madeByAnother(
  env: Env,
  note: { id: string; path: string; kind?: string | null },
  who: Whoever,
): Promise<boolean> {
  if (!isWebNote(note)) return false
  const row = await env.DB.prepare(`select ${makerOf('notes')} as maker from notes where id = ?`)
    .bind(note.id)
    .first<{ maker: string | null }>()
  return row?.maker !== whoIs(who)
}
export type Whose = 'everybody' | 'viewer' | 'another'
export async function whoseAt(env: Env, who: string, places: readonly (readonly [space: string, path: string])[]) {
  const rows = await among<{ space_id: string; path: string; whose: Whose }>(
    env,
    places.map((place) => JSON.stringify(place)),
    `select n.space_id, n.path, case when not ${webNoteIn('n')} then 'everybody'
                                    when ${makerOf('n')} is ?2 then 'viewer' else 'another' end as whose
       from json_each(?1) s cross join notes n
         on n.space_id = s.value ->> 0 and n.path = s.value ->> 1 and n.deleted = 0`,
    who,
  )
  const whose = new Map(rows.map((row) => [`${row.space_id}\u0000${row.path}`, row.whose]))
  return (space: string, path: string): Whose | undefined => whose.get(`${space}\u0000${path}`)
}
export async function webNotesKeptFrom(env: Env, who: string, spaceIds: readonly string[]): Promise<Shut> {
  const { results } = await env.DB.prepare(
    `select space_id, path from notes
      where space_id in (select value from json_each(?1)) and deleted = 0 and ${keptFrom('notes', '?2')}`,
  )
    .bind(JSON.stringify([...new Set(spaceIds)]), who)
    .all<{ space_id: string; path: string }>()
  const kept = new Set(results.map((row) => `${row.space_id}\u0000${row.path}`))
  return (spaceId, path) => kept.has(`${spaceId}\u0000${path}`)
}
