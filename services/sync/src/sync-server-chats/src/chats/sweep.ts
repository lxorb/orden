import { type Env, UNREAD_CHAT } from '../../../sync-server/src/api'
import { noteChatFiles } from '../../../sync-server-engine/src/api'
import { fileOf } from './pointer'

const AT_ONCE = 80
const KEPT_FOR = 30 * 24 * 60 * 60 * 1000
const ORPHANED_AFTER = 7 * 24 * 60 * 60 * 1000
export async function sweepChats(env: Env, at: number): Promise<number> {
  await env.DB.prepare(
    `update chats set ended_at = ?1
      where ended_at is null
        and (exists (select 1 from spaces s where s.id = chats.space_id
                        and s.deleted = 1 and s.deleted_at is null)
             or ((file_id is not null or coalesce(last_at, created_at) < ?2)
                 and ${fileOf('chats', '(f.deleted = 0 or f.deleted_at is not null)', UNREAD_CHAT)} is null))`,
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
