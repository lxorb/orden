import { keepAssets, writtenWhole } from '../notes'
import { noteText } from '../text'
import {
  type Env,
  forgetWords,
  FRONT_REV,
  isHash,
  NAMES_REV,
  type Note,
  picturesOf,
  writeFront,
} from '../../../sync-server/src/api'

const AT_ONCE = 200
const PUBLISHED_AT_ONCE = 50
type Unread = Pick<Note, 'id' | 'space_id' | 'hash' | 'front'>
async function readAgain(env: Env, row: Unread): Promise<void> {
  const source = await noteText(env, row.space_id, row)
  const whole = await writtenWhole(env, row.space_id)
  const names = whole ? [] : [...picturesOf(source)].filter((one) => !isHash(one))
  const kept = await keepAssets(env, row, source, whole || row.front === null, names)
  await env.DB.batch([
    forgetWords(env, row.id),
    env.DB.prepare(
      `update notes set front = case hash when ?1 then ?2 else front end,
                        front_rev = case hash when ?1 then ?3 else 0 end where id = ?4`,
    ).bind(row.hash, writeFront(source), kept ? NAMES_REV : 0, row.id),
  ])
}
export async function readNames(env: Env, note: Note): Promise<void> {
  if ((note.front_rev ?? NAMES_REV) < NAMES_REV) await readAgain(env, note)
}
export async function fillFronts(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select id, space_id, hash, front from notes
      where (front is null or front_rev < ?) and (deleted = 0 or size > 0) and kind != 'file'
      order by front is null desc
      limit ?`,
  )
    .bind(FRONT_REV, AT_ONCE)
    .all<Unread>()
  await Promise.all(results.map((row) => readAgain(env, row)))
  return results.length
}
export async function fillPublished(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select n.id, n.space_id, n.hash, n.front from published_notes p join notes n on n.id = p.note_id
      where n.front_rev < ? and n.kind != 'file'
      order by n.front_rev desc
      limit ?`,
  )
    .bind(NAMES_REV, PUBLISHED_AT_ONCE)
    .all<Unread>()
  await Promise.all(results.map((row) => readAgain(env, row)))
  return results.length
}
