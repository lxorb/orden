import type { Env } from '../../../sync-server/src/api'
import { noteChatFiles } from '../../../sync-server-engine/src/api'
import { opens } from './pointer'

const AT_ONCE = 80
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000
const ORPHANED_AFTER = 7 * 24 * 60 * 60 * 1000
const NONE_KEPT = 'not exists (select 1 from notes n where (n.deleted = 0 or n.deleted_at is not null) and'
export async function sweepChats(env: Env, at: number): Promise<number> {
  await env.DB.prepare(
    `update chats set ended_at = ?1
      where ended_at is null
        and ((file_id is not null and ${NONE_KEPT} n.id = chats.file_id)
                                  and ${NONE_KEPT} ${opens('n', 'chats')}))
             or exists (select 1 from spaces s where s.id = chats.space_id
                           and s.deleted = 1 and s.deleted_at is null)
             or (file_id is null and coalesce(last_at, created_at) < ?2))`,
  )
    .bind(at, at - ORPHANED_AFTER)
    .run()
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
