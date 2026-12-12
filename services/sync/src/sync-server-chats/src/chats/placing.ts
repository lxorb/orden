import { apply, chatState, judged, samePost } from '@orden/chats'
import type { Event, FileRef, Logged, Mention, Message, Meta, Post, Preview, Role, Who } from '@orden/chats'
import { BURST_POSTS, BURST_SECONDS, EVENTS_A_MINUTE } from '@orden/chats/limits'
import { fileNameOf } from '@orden/chats/file-name'
import type { Refusal } from '@orden/chats/wire'

export const INVALID: Refusal = 'invalid'
export const ROLE: Refusal = 'role'
export const RATE: Refusal = 'rate'
export interface Asker {
  who: Who
  role: Role
  device?: string
}
export interface Effects {
  called: Mention[]
  answered: Who | null
  files: FileRef[]
  freed: FileRef[]
  freedBy: Who | null
}
export interface EventRow extends Record<string, SqlStorageValue> {
  seq: number
  id: string
  kind: string
  target: string | null
  message: string | null
  parent: string | null
  author: string
  device: string | null
  at: number
  made_at: number | null
  body: string
}
export function loggedOf(row: EventRow): Logged {
  const placed: Logged = {
    ...(JSON.parse(row.body) as Event),
    seq: row.seq,
    at: row.at,
    author: row.author as Who,
  }
  if (row.device) placed.device = row.device
  if (row.made_at !== null) placed.madeAt = row.made_at
  return placed
}
function messageIn(sql: SqlStorage, id: string): Message | null {
  const row = sql.exec<{ json: string }>('select json from messages where id = ?', id).toArray()[0]
  return row ? (JSON.parse(row.json) as Message) : null
}
export function metaOf(sql: SqlStorage): Meta {
  const kept = new Map(
    sql
      .exec<{ key: string; value: string | null }>('select key, value from meta')
      .toArray()
      .map((one) => [one.key, one.value]),
  )
  return {
    topic: kept.get('topic') ?? '',
    posting: kept.get('posting') === 'owner' ? 'owner' : 'writers',
    slowmode: Number(kept.get('slowmode') ?? 0) || 0,
  }
}
export function readMeta(sql: SqlStorage, key: string): string | null {
  return sql.exec<{ value: string | null }>('select value from meta where key = ?', key).toArray()[0]?.value ?? null
}
export function setMeta(sql: SqlStorage, key: string, value: string | null): void {
  sql.exec(
    `insert into meta (key, value) values (?, ?)
     on conflict(key) do update set value = excluded.value`,
    key,
    value,
  )
}
function paced(sql: SqlStorage, who: Who, kind: string, most: number, window: number, at: number): boolean {
  const row = sql
    .exec<{ since: number; count: number }>('select since, count from paces where who = ? and kind = ?', who, kind)
    .toArray()[0]
  const fresh = !row || at - row.since >= window
  const count = fresh ? 1 : row.count + 1
  sql.exec(
    `insert into paces (who, kind, since, count) values (?, ?, ?, ?)
     on conflict(who, kind) do update set since = excluded.since, count = excluded.count`,
    who,
    kind,
    fresh ? at : row.since,
    count,
  )
  return count <= most
}
function targetOf(event: Event): string | null {
  return 'target' in event ? event.target : null
}
function takenBack(sql: SqlStorage, message: string, who: Who): boolean {
  return (
    sql
      .exec(
        `select 1 from withdrawn where message = ? and author = ?
         union all select 1 from events where target = ? and kind = 'delete' and author = ?`,
        message,
        who,
        message,
        who,
      )
      .toArray().length > 0
  )
}
export function admit(sql: SqlStorage, event: Event, asker: Asker, at: number): Refusal | 'settled' | null {
  const meta = metaOf(sql)
  const target = targetOf(event)
  const message = target === null ? null : messageIn(sql, target)
  const mine = message?.author === asker.who
  const post = event.kind === 'schedule' ? event.post : event.kind === 'post' ? event : null
  const named = post?.message ?? target
  const judgedAs = judged(asker, event, message, meta.posting, named !== null && takenBack(sql, named, asker.who))
  if (judgedAs === 'withdrawn') return 'settled'
  if (judgedAs === 'withdraw') {
    if (!paced(sql, asker.who, 'events', EVENTS_A_MINUTE, 60_000, at)) return 'rate'
    if (target !== null) withdraw(sql, target, asker.who)
    return 'settled'
  }
  if (judgedAs) return judgedAs
  if (event.kind === 'vote') {
    const poll = message?.poll
    if (!poll || (poll.ends !== undefined && at > poll.ends)) return 'gone'
    if (event.answers.some((one) => one >= poll.answers.length)) return 'invalid'
    if (!poll.several && event.answers.length > 1) return 'invalid'
    if (event.close && !mine) return 'role'
  }
  if (post) {
    const blocked = blockedPost(sql, post, asker.who)
    if (blocked) return blocked
    for (const named of [post.parent, post.quote]) {
      if (named !== undefined && !(messageIn(sql, named)?.deleted === false)) return 'gone'
    }
    if (meta.slowmode > 0 && asker.role !== 'owner' && event.kind === 'post') {
      if (!paced(sql, asker.who, 'slow', 1, meta.slowmode * 1000, at)) return 'slow'
    }
    if (!paced(sql, asker.who, 'posts', BURST_POSTS, BURST_SECONDS * 1000, at)) return 'rate'
  }
  return paced(sql, asker.who, 'events', EVENTS_A_MINUTE, 60_000, at) ? null : 'rate'
}
export function withdraw(sql: SqlStorage, message: string, who: Who): void {
  sql.exec('insert or ignore into withdrawn (message, author) values (?, ?)', message, who)
}
export function blockedPost(sql: SqlStorage, post: Post, who: Who): 'settled' | 'invalid' | null {
  if (takenBack(sql, post.message, who)) return 'settled'
  const placed = sql
    .exec<{ author: string; body: string }>(
      "select author, body from events where message = ? and kind = 'post'",
      post.message,
    )
    .toArray()[0]
  if (placed) return placed.author === who && samePost(JSON.parse(placed.body) as Post, post) ? 'settled' : 'invalid'
  return heldFor(sql, post.message, who) === 'other' ? 'invalid' : null
}
function heldFor(sql: SqlStorage, message: string, who: Who): 'mine' | 'other' | null {
  const row = sql.exec<{ author: string }>('select author from scheduled where message = ?', message).toArray()[0]
  if (!row) return null
  return row.author === who ? 'mine' : 'other'
}
export function placedEvent(sql: SqlStorage, id: string): Logged | null {
  const row = sql.exec<EventRow>('select * from events where id = ?', id).toArray()[0]
  return row ? loggedOf(row) : null
}
export function place(
  sql: SqlStorage,
  event: Exclude<Event, { kind: 'schedule' }>,
  asker: Asker,
  at: number,
  madeAt?: number,
): { logged: Logged; effects: Effects } {
  const target = targetOf(event)
  const before = target === null ? null : messageIn(sql, target)
  const written = madeAt !== undefined && madeAt < at - 60_000 ? madeAt : null
  const { seq } = sql
    .exec<{ seq: number }>(
      `insert into events (id, kind, target, message, parent, author, device, at, made_at, body)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) returning seq`,
      event.id,
      event.kind,
      target,
      event.kind === 'post' ? event.message : null,
      event.kind === 'post' ? (event.parent ?? null) : null,
      asker.who,
      asker.device ?? null,
      at,
      written,
      JSON.stringify(event),
    )
    .one()
  const logged: Logged = { ...event, seq, at, author: asker.who }
  if (asker.device) logged.device = asker.device
  if (written !== null) logged.madeAt = written
  if (event.kind === 'meta') {
    if (event.topic !== undefined) setMeta(sql, 'topic', event.topic)
    if (event.posting !== undefined) setMeta(sql, 'posting', event.posting)
    if (event.slowmode !== undefined) setMeta(sql, 'slowmode', String(event.slowmode))
  } else {
    const ids = event.kind === 'post' ? [event.message, event.parent] : [target, before?.parent]
    keep(
      sql,
      replayed(
        sql,
        ids.filter((one): one is string => typeof one === 'string'),
      ),
    )
  }
  const answered =
    event.kind === 'post' && event.parent !== undefined ? (messageIn(sql, event.parent)?.author ?? null) : null
  return {
    logged,
    effects: {
      called: event.kind === 'post' ? (event.mentions ?? []) : [],
      answered: answered === asker.who ? null : answered,
      files:
        event.kind === 'post' ? namedBy(event.files, event.preview) : event.kind === 'edit' ? (event.files ?? []) : [],
      freed: before && !before.deleted && frees(event) ? namedBy(before.files, before.preview) : [],
      freedBy: before?.author ?? null,
    },
  }
}
function namedBy(files: readonly FileRef[] | undefined, preview: Preview | undefined): FileRef[] {
  const picture = preview?.picture
  const named = [...(files ?? [])]
  if (picture) named.push({ hash: picture, name: fileNameOf(preview.title), size: 0, type: 'image/webp' })
  return named
}
function frees(event: Event): boolean {
  return event.kind === 'delete' || (event.kind === 'edit' && event.files !== undefined)
}
function replayed(sql: SqlStorage, ids: readonly string[]): Message[] {
  if (!ids.length) return []
  const list = ids.map(() => '?').join(', ')
  const rows = sql
    .exec<EventRow>(
      `select * from events
        where message in (${list}) or target in (${list}) or parent in (${list})
           or target in (select message from events where parent in (${list}))
        order by seq`,
      ...ids,
      ...ids,
      ...ids,
      ...ids,
    )
    .toArray()
  const state = chatState()
  for (const row of rows) apply(state, loggedOf(row))
  return ids.flatMap((id) => state.messages.get(id) ?? [])
}
function keep(sql: SqlStorage, messages: readonly Message[]): void {
  for (const message of messages) {
    sql.exec(
      `insert into messages (seq, id, author, at, parent, deleted, replies, body, json)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?)
       on conflict(id) do update set deleted = excluded.deleted, replies = excluded.replies,
         body = excluded.body, json = excluded.json`,
      message.seq,
      message.id,
      message.author,
      message.at,
      message.parent ?? null,
      message.deleted ? 1 : 0,
      message.replies,
      message.body,
      JSON.stringify(message),
    )
  }
}
