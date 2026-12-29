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
  picturesRead,
  writeFront,
} from '../../../sync-server/src/api'

const AT_ONCE = 200
const PUBLISHED_AT_ONCE = 50
type Unread = Pick<Note, 'id' | 'space_id' | 'hash' | 'front' | 'meta'>
async function readAgain(env: Env, row: Unread): Promise<void> {
  const source = await noteText(env, row.space_id, row)
  const whole = await writtenWhole(env, row.space_id)
  const names = whole ? [] : [...picturesOf(source)].filter((one) => !isHash(one))
  const reading = { ...row, meta: row.meta ?? null }
  const pictures = await picturesRead(env, reading, source, whole || row.front === null, names)
  await env.DB.batch([
    forgetWords(env, row.id),
    env.DB.prepare('update notes set front = ? where id = ? and hash = ?').bind(writeFront(source), row.id, row.hash),
    ...pictures(row.id),
  ])
  await keepAssets(env, row)
}
export async function readNames(env: Env, note: Note): Promise<void> {
  if ((note.front_rev ?? 0) < NAMES_REV) await readAgain(env, note)
}
export async function fillFronts(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select id, space_id, hash, front, meta from notes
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
    `select n.id, n.space_id, n.hash, n.front, n.meta from published_notes p join notes n on n.id = p.note_id
      where n.front_rev < ? and n.kind != 'file'
      order by n.front_rev desc
      limit ?`,
  )
    .bind(NAMES_REV, PUBLISHED_AT_ONCE)
    .all<Unread>()
  await Promise.all(results.map((row) => readAgain(env, row)))
  return results.length
}
