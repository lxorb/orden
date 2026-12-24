import { type ChatPush, pushText } from '@orden/chats/push'
import { isWho } from '@orden/chats/wire'
import { Hono } from 'hono'
import {
  type App,
  type Env,
  liveTarget,
  now,
  objectBody,
  type PushTarget,
  sendPush,
} from '../../../sync-server/src/api'
import { NO_SUCH_CHAT, NOT_THAT, ONLY_ACCOUNTS } from './ask'
import { reachAs, reachChat } from './reach'

export const MOST_REMINDERS = 200
export const KEPT_AFTER = 7 * 24 * 60 * 60 * 1000
const TRY_AGAIN_AFTER = 300_000
const MOST_TRIES = 4
const FURTHEST = 400 * 24 * 60 * 60 * 1000
const AT_ONCE = 200
const ID = /^[0-9A-Za-z_-]{8,64}$/
const MESSAGE = /^[0-9A-Za-z_-]{1,64}$/
const TOO_MANY = 'that is too many reminders'
const SHOWN = 'id, chat_id as chat, message_id as message, author, seq, line, at, sent_at as sentAt'
interface Shown {
  id: string
  chat: string
  message: string
  author: string
  seq: number
  line: string
  at: number
  sentAt: number | null
}
const whole = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
export const reminders = new Hono<App>()
reminders.get('/reminders', async (context) => {
  const who = context.get('who')
  if (who.kind !== 'user') return context.json({ reminders: [] })
  const { results } = await context.env.DB.prepare(
    `select ${SHOWN} from chat_reminders where user_id = ?1 and (sent_at is null or sent_at > ?2) order by at, id`,
  )
    .bind(who.user.id, now() - KEPT_AFTER)
    .all<Shown>()
  return context.json({ reminders: results })
})
reminders.put('/reminders/:id', async (context) => {
  const who = context.get('who')
  if (who.kind !== 'user') return context.json({ error: ONLY_ACCOUNTS }, 403)
  const id = context.req.param('id')
  const sent = await objectBody(context)
  const at = sent?.at
  const at0 = now()
  if (
    !ID.test(id) ||
    !sent ||
    typeof sent.chat !== 'string' ||
    typeof sent.message !== 'string' ||
    !MESSAGE.test(sent.message) ||
    !isWho(sent.author) ||
    !whole(sent.seq) ||
    sent.seq < 0 ||
    typeof sent.line !== 'string' ||
    !whole(at) ||
    at > at0 + FURTHEST
  ) {
    return context.json({ error: NOT_THAT }, 400)
  }
  const reached = await reachChat(context.env, who, sent.chat)
  if (!reached) return context.json({ error: NO_SUCH_CHAT }, 404)
  await context.env.DB.prepare(
    `insert into chat_reminders (id, user_id, chat_id, message_id, author, seq, line, at, created_at)
     select ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
      where (select count(*) from chat_reminders where user_id = ?2 and sent_at is null) < ?10
         or exists (select 1 from chat_reminders where id = ?1)
     on conflict (id) do update set at = excluded.at, sent_at = null, tries = 0, retry_at = null
      where chat_reminders.user_id = excluded.user_id`,
  )
    .bind(
      id,
      who.user.id,
      reached.chat,
      sent.message,
      sent.author,
      sent.seq,
      pushText(sent.line),
      at,
      at0,
      MOST_REMINDERS,
    )
    .run()
  const held = await context.env.DB.prepare(`select ${SHOWN} from chat_reminders where id = ? and user_id = ?`)
    .bind(id, who.user.id)
    .first<Shown>()
  return held?.at === at ? context.json(held) : context.json({ error: TOO_MANY }, 409)
})
reminders.delete('/reminders/:id', async (context) => {
  const who = context.get('who')
  if (who.kind !== 'user') return context.json({ error: ONLY_ACCOUNTS }, 403)
  await context.env.DB.prepare('delete from chat_reminders where id = ? and user_id = ?')
    .bind(context.req.param('id'), who.user.id)
    .run()
  return context.json({ ok: true })
})
export async function sendChatReminders(
  env: Env,
  at: number,
  send: typeof fetch = (input, init) => fetch(input, init),
): Promise<number> {
  await env.DB.prepare('delete from chat_reminders where sent_at is not null and sent_at < ?')
    .bind(at - KEPT_AFTER)
    .run()
  const { results: due } = await env.DB.prepare(
    `select ${SHOWN}, user_id as user, tries from chat_reminders
      where sent_at is null and at <= ?1 and coalesce(retry_at, 0) <= ?1
      order by retry_at is not null, at limit ?2`,
  )
    .bind(at, AT_ONCE)
    .all<Shown & { user: string; tries: number }>()
  let sent = 0
  for (const one of due) {
    const again = at + TRY_AGAIN_AFTER * 2 ** one.tries
    const claimed = await env.DB.prepare(
      `update chat_reminders set tries = ?2 + 1, retry_at = ?3, sent_at = case when ?2 + 1 >= ${MOST_TRIES} then ?4 end
        where id = ?1 and at <= ?4 and tries = ?2 and sent_at is null`,
    )
      .bind(one.id, one.tries, again, at)
      .run()
    if (!claimed.meta.changes) continue
    const settled = env.DB.prepare(
      'update chat_reminders set sent_at = ?1 where id = ?2 and retry_at = ?3 and sent_at is null',
    ).bind(at, one.id, again)
    const reached = await reachAs(env, { id: one.user, guest: false }, one.chat)
    if (!reached) {
      await settled.run()
      continue
    }
    const { results: targets } = await env.DB.prepare(
      `select t.id, t.user_id, t.kind, t.token, t.zone, t.app from push_targets t
        where t.user_id = ?1 and t.app = 'chat' and ${liveTarget('?2')}`,
    )
      .bind(one.user, at)
      .all<PushTarget>()
    const fields: Omit<ChatPush, 'kind' | 'id' | 'title' | 'body'> = {
      v: '1',
      chat: reached.chat,
      space: reached.space,
      message: one.message,
      seq: String(one.seq),
      at: String(one.at),
      from: isWho(one.author) ? one.author : `user:${one.user}`,
      reason: 'reminder',
      text: one.line ? 'yes' : 'no',
      to: one.user,
    }
    const delivered = await Promise.all(
      targets.map((target) =>
        sendPush(env, target, { kind: 'chat', id: one.id, title: 'Reminder', body: one.line, fields }, at, send),
      ),
    )
    if (delivered.includes('sent')) sent++
    else if (delivered.includes('busy') && !delivered.includes('failed')) continue
    await settled.run()
  }
  return sent
}
