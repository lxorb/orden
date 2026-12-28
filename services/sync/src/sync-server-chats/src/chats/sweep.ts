import { type Env, note } from '../../../sync-server/src/api'
import { noteChatFiles } from '../../../sync-server-engine/src/api'
import { linking, pointersIn } from './pointer'

const AT_ONCE = 80
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000
const ORPHANED_AFTER = 7 * 24 * 60 * 60 * 1000
interface Unpointed {
  chat: string
  space: string
  file: string | null
  ends: number
}
async function pointedAgainOrEnded(env: Env, at: number): Promise<void> {
  const { results } = await env.DB.prepare(
    `select ch.id as chat, ch.space_id as space, ch.file_id as file,
            case when ch.file_id is null then coalesce(ch.last_at, ch.created_at) < ?1
                 else n.id is null or n.deleted_at is null end as ends
       from chats ch join spaces s on s.id = ch.space_id and s.deleted = 0
       left join notes n on n.id = ch.file_id
      where ch.ended_at is null and (n.id is null or n.deleted = 1)
      order by ends desc limit ?2`,
  )
    .bind(at - ORPHANED_AFTER, AT_ONCE)
    .all<Unpointed>()
  const next = '(select next from space_cursor where space_id = ?)'
  for (const space of new Set(results.map((one) => one.space))) {
    const read = await env.DB.prepare(`select ${next} as next`).bind(space).first<{ next: number | null }>()
    const pointers = await pointersIn(env, space).catch((error: unknown) => {
      note(`chats of ${space}`, error, null)
    })
    if (!pointers) continue
    const settled = results.flatMap((one) => {
      if (one.space !== space) return []
      const to = pointers.get(one.chat)
      if (to !== undefined) return [linking(env, one.chat, space, to)]
      const ending = `update chats set ended_at = ?
        where id = ? and space_id = ? and file_id is ? and ended_at is null and ${next} is ?`
      const as = [at, one.chat, space, one.file, space, read?.next ?? null]
      return one.ends ? [env.DB.prepare(ending).bind(...as)] : []
    })
    if (settled.length) await env.DB.batch(settled)
  }
}
export async function sweepChats(env: Env, at: number): Promise<number> {
  await env.DB.prepare(
    `update chats set ended_at = ?
      where ended_at is null
        and exists (select 1 from spaces s where s.id = chats.space_id and s.deleted = 1 and s.deleted_at is null)`,
  )
    .bind(at)
    .run()
  await pointedAgainOrEnded(env, at)
  const { results } = await env.DB.prepare('select id from chats where ended_at is not null and ended_at < ? limit ?')
    .bind(at - KEPT_FOR, AT_ONCE)
    .all<{ id: string }>()
  if (!results.length) return 0
  const ids = JSON.stringify(results.map((one) => one.id))
  await env.DB.batch([
    env.DB.prepare(
      `insert or ignore into leftovers (what, since)
         select 'chats/' || id, ? from chats where id in (select value from json_each(?))`,
    ).bind(at, ids),
    noteChatFiles(env, 'f.chat_id in (select value from json_each(?2))', at, ids),
    ...['chat_reads', 'chat_reminders', 'chat_files', 'chat_sockets'].map((table) =>
      env.DB.prepare(`delete from ${table} where chat_id in (select value from json_each(?))`).bind(ids),
    ),
    env.DB.prepare('delete from chats where id in (select value from json_each(?))').bind(ids),
  ])
  return results.length
}
