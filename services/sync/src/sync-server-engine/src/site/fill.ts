import { keepAssets } from '../notes'
import { noteText } from '../text'
import { type Env, forgetWords, FRONT_REV, sha256, UNREAD_CHAT, writeFront } from '../../../sync-server/src/api'

const AT_ONCE = 200
export async function fillFronts(env: Env): Promise<number> {
  const { results } = await env.DB.prepare(
    `select id, space_id, hash, front is null as fresh from notes
      where (front is null or front_rev < ? or ${UNREAD_CHAT}) and (deleted = 0 or size > 0) and kind != 'file'
      order by front is null desc
      limit ?`,
  )
    .bind(FRONT_REV, AT_ONCE)
    .all<{ id: string; space_id: string; hash: string; fresh: number }>()
  if (!results.length) return 0
  const writes = await Promise.all(
    results.map(async (row) => {
      const source = await noteText(env, row.space_id, row)
      const kept = await keepAssets(env, row, source, row.fresh === 1)
      return [
        forgetWords(env, row.id),
        env.DB.prepare('update notes set front = ?, front_rev = ? where id = ? and hash = ?').bind(
          writeFront(source, (await sha256(source)) === row.hash),
          kept ? FRONT_REV : 0,
          row.id,
          row.hash,
        ),
      ]
    }),
  )
  await env.DB.batch(writes.flat())
  return results.length
}
