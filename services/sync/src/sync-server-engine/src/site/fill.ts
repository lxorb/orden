import { keepAssets, noteKey } from '../notes'
import { type Env, forgetWords, FRONT_REV, writeFront } from '../../../sync-server/src/api'

const AT_ONCE = 200
export async function fillFronts(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select id, space_id, front is null as fresh from notes
      where (front is null or front_rev < ?) and (deleted = 0 or size > 0) and kind != 'file'
      order by front is null desc
      limit ?`,
  )
    .bind(FRONT_REV, AT_ONCE)
    .all<{ id: string; space_id: string; fresh: number }>()
  if (!results.length) return 0
  const writes = await Promise.all(
    results.map(async (row) => {
      const object = await env.NOTES.get(noteKey(row.space_id, row.id))
      const source = object ? await object.text() : ''
      const kept = await keepAssets(env, row, source, row.fresh === 1)
      return [
        forgetWords(env, row.id),
        env.DB.prepare('update notes set front = ?, front_rev = ? where id = ?').bind(
          writeFront(source),
          kept ? FRONT_REV : 0,
          row.id,
        ),
      ]
    }),
  )
  await env.DB.batch(writes.flat())
  return results.length
}
