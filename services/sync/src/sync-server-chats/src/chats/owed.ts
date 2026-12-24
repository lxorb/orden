import type { Post, Who } from '@orden/chats'
import type { Env } from '../../../sync-server/src/api'
import { noteUnusedBy } from '../../../sync-server-engine/src/api'
import { flushSoon } from './meta'
import { hubIdOf } from './reach'

const AT_ONCE = 200
const NAMES_FILE = `select 1 from messages m
  where m.deleted = 0
    and (json_extract(m.json, '$.preview.picture') = ?1
         or exists (select 1 from json_each(m.json, '$.files') f
                     where json_extract(f.value, '$.hash') = ?1
                        or json_extract(f.value, '$.preview') = ?1))
  order by m.seq desc limit 1`
export function filesOf(post: Pick<Post, 'files' | 'preview'>): string[] {
  return [
    ...(post.files ?? []).flatMap((file) => (file.preview ? [file.hash, file.preview] : [file.hash])),
    ...(post.preview?.picture ? [post.preview.picture] : []),
  ]
}
export function oweFiles(sql: SqlStorage, some: readonly string[], but: readonly string[], freedBy: Who | null): void {
  const owed = some.filter((hash) => !but.includes(hash))
  for (const hash of owed) sql.exec('insert into owed_files (hash, freed_by) values (?, ?)', hash, freedBy)
  if (owed.length) flushSoon(sql)
}
export function filesOwed(sql: SqlStorage): string[] {
  return sql
    .exec<{ hash: string }>('select hash from owed_files')
    .toArray()
    .map((one) => one.hash)
}
export async function tellFiles(env: Env, sql: SqlStorage, chat: string): Promise<void> {
  const owed = sql
    .exec<{ n: number; hash: string; freed_by: Who | null }>('select * from owed_files order by n limit ?', AT_ONCE)
    .toArray()
  const last = owed.at(-1)
  if (!last) return
  const at = Date.now()
  const named = (hash: string) => sql.exec(NAMES_FILE, hash).toArray().length > 0
  const hashes = JSON.stringify(owed.map((one) => one.hash))
  const held = JSON.stringify(owed.map((one) => one.hash).filter(named))
  await env.DB.batch([
    ...owed.flatMap(({ hash, freed_by: by }) =>
      by?.startsWith('user:') ? [noteUnusedBy(env, hubIdOf(by), [hash], at)] : [],
    ),
    env.DB.prepare(
      `insert into chat_files (chat_id, hash, size, type, name, at)
         select c.id, value, 0, '', '', ?3 from chats c, json_each(?2) where c.id = ?1
       on conflict(chat_id, hash) do nothing`,
    ).bind(chat, held, at),
    env.DB.prepare(
      `delete from chat_files where chat_id = ?1 and hash in (select value from json_each(?2))
          and hash not in (select value from json_each(?3))`,
    ).bind(chat, hashes, held),
  ])
  sql.exec('delete from owed_files where n <= ?', last.n)
  if (owed.length === AT_ONCE) await tellFiles(env, sql, chat)
}
