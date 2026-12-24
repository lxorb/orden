import type { Event, Post, Who } from '@orden/chats'
import { eventOf, type Refusal } from '@orden/chats/wire'
import type { Asker } from './placing'

const RETRY_FIRST = 30_000
const RETRY_MOST = 3_600_000
const AT_ONCE = 50
export interface HeldRow extends Record<string, SqlStorageValue> {
  id: string
  message: string
  author: string
  device: string | null
  send_at: number
  post: string
  refused: string | null
}
export function filesOf(post: Pick<Post, 'files' | 'preview'>): string[] {
  return [
    ...(post.files ?? []).flatMap((file) => (file.preview ? [file.hash, file.preview] : [file.hash])),
    ...(post.preview?.picture ? [post.preview.picture] : []),
  ]
}
const filesIn = (row: HeldRow) => filesOf(JSON.parse(row.post) as Post)
export function postIn(row: HeldRow): Post | null {
  const post = eventOf(JSON.parse(row.post))
  return post?.kind === 'post' ? post : null
}
function drop(sql: SqlStorage, id: string): void {
  sql.exec('delete from scheduled where id = ?', id)
  sql.exec('delete from scheduled_tries where id = ?', id)
}
function keep(sql: SqlStorage, row: HeldRow): void {
  sql.exec(
    `insert into scheduled (id, message, author, device, send_at, post, refused)
     values (?, ?, ?, ?, ?, ?, ?)`,
    row.id,
    row.message,
    row.author,
    row.device,
    row.send_at,
    row.post,
    row.refused,
  )
}
export function heldAs(sql: SqlStorage, id: string): HeldRow | undefined {
  return sql.exec<HeldRow>('select * from scheduled where id = ?', id).toArray()[0]
}
export function heldBy(sql: SqlStorage, who: string): HeldRow[] {
  return sql.exec<HeldRow>('select * from scheduled where author = ? order by send_at', who).toArray()
}
export function heldByOther(sql: SqlStorage, message: string, who: Who): boolean {
  return sql.exec('select 1 from scheduled where message = ? and author <> ?', message, who).toArray().length > 0
}
export function filesHeldBy(sql: SqlStorage, who: string): string[] {
  return heldBy(sql, who).flatMap(filesIn)
}
export function letGo(sql: SqlStorage, who: Who, message: string, still?: Post): string[] | null {
  const rows = sql.exec<HeldRow>('select * from scheduled where message = ? and author = ?', message, who).toArray()
  if (!rows.length) return null
  for (const row of rows) drop(sql, row.id)
  const kept = new Set(still ? filesOf(still) : [])
  return rows.flatMap(filesIn).filter((hash) => !kept.has(hash))
}
export function hold(sql: SqlStorage, asker: Asker, event: Extract<Event, { kind: 'schedule' }>): string[] {
  const freed = letGo(sql, asker.who, event.post.message, event.post) ?? []
  keep(sql, {
    id: event.id,
    message: event.post.message,
    author: asker.who,
    device: asker.device ?? null,
    send_at: event.sendAt,
    post: JSON.stringify(event.post),
    refused: null,
  })
  return freed
}
export function dueBy(sql: SqlStorage, now: number): HeldRow[] {
  return sql
    .exec<HeldRow>(
      `select s.* from scheduled s left join scheduled_tries t on t.id = s.id
        where s.send_at <= ? and s.refused is null and coalesce(t.next_at, 0) <= ?
        order by s.send_at limit ?`,
      now,
      now,
      AT_ONCE,
    )
    .toArray()
}
export function nextDue(sql: SqlStorage): number | null {
  return sql
    .exec<{ at: number | null }>(
      `select min(max(s.send_at, coalesce(t.next_at, 0))) as at from scheduled s
        left join scheduled_tries t on t.id = s.id
        where s.refused is null`,
    )
    .one().at
}
export function tryLater(sql: SqlStorage, id: string, now: number): void {
  const before = sql.exec<{ tries: number }>('select tries from scheduled_tries where id = ?', id).toArray()[0]
  const tries = (before?.tries ?? 0) + 1
  sql.exec(
    `insert into scheduled_tries (id, tries, next_at) values (?, ?, ?)
     on conflict (id) do update set tries = excluded.tries, next_at = excluded.next_at`,
    id,
    tries,
    now + Math.min(RETRY_FIRST * 2 ** (tries - 1), RETRY_MOST),
  )
}
export function settle(sql: SqlStorage, row: HeldRow, now: number, refused: Refusal | null): void {
  if (refused === 'rate' || refused === 'slow') {
    tryLater(sql, row.id, now)
    return
  }
  drop(sql, row.id)
  if (refused) keep(sql, { ...row, send_at: now, refused })
}
