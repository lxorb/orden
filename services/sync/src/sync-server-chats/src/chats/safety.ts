import type { Message, Who } from '@orden/chats'
import { isWho, messageOf } from '@orden/chats/wire'
import { Hono } from 'hono'
import {
  type App,
  askHub,
  type Env,
  escape,
  type Letter,
  mayMail,
  newId,
  now,
  objectBody,
  oneLine,
  sendLetter,
  within,
  withLetter,
} from '../../../sync-server/src/api'
import { askChat, NO_SUCH_CHAT, NOT_THAT } from './ask'
import { reachChat, reaching } from './reach'

export const MOST_BLOCKED = 500
const LONGEST_REASON = 1000
const LONGEST_SNAPSHOT = 1000
const MAILED_AT_ONCE = 20
const KEPT_FOR = 365 * 24 * 60 * 60 * 1000
const isPerson = (value: unknown): value is Who => isWho(value) && !value.startsWith('program:')
export const safety = new Hono<App>()
safety.get('/blocks', async (context) => {
  const { results } = await context.env.DB.prepare(
    'select blocked from chat_blocks where user_id = ? order by created_at, blocked',
  )
    .bind(context.get('user').id)
    .all<{ blocked: string }>()
  return context.json({ blocked: results.map((one) => one.blocked) })
})
safety.put('/blocks/:who', async (context) => {
  const { id } = context.get('user')
  const blocked = context.req.param('who')
  if (!isPerson(blocked) || blocked === `user:${id}`) return context.json({ error: NOT_THAT }, 400)
  const { meta } = await context.env.DB.prepare(
    `insert into chat_blocks (user_id, blocked, created_at)
     select ?1, ?2, ?3 where (select count(*) from chat_blocks where user_id = ?1) < ?4
         or exists (select 1 from chat_blocks where user_id = ?1 and blocked = ?2)
     on conflict (user_id, blocked) do update set created_at = created_at`,
  )
    .bind(id, blocked, now(), MOST_BLOCKED)
    .run()
  if (!meta.changes) return context.json({ error: 'that is too many people blocked' }, 409)
  await askHub(context.env, id, 'chats')
  return context.json({ ok: true })
})
safety.delete('/blocks/:who', async (context) => {
  const { id } = context.get('user')
  await context.env.DB.prepare('delete from chat_blocks where user_id = ? and blocked = ?')
    .bind(id, context.req.param('who'))
    .run()
  await askHub(context.env, id, 'chats')
  return context.json({ ok: true })
})
interface Report {
  id: string
  reporter: string
  chat_id: string
  space_id: string
  message_id: string | null
  reported: string
  created_at: number
}
async function messageIn(env: Env, chat: string, id: string): Promise<Message | null> {
  const query = new URLSearchParams({ id }).toString()
  const answer = await askChat(env, chat, 'message', {}, { url: `https://chats.invalid/${chat}?${query}` })
  if (!answer?.ok) return null
  return messageOf((await answer.json<{ message?: unknown }>()).message)
}
export async function reportOf(env: Env, id: string) {
  const report = await env.DB.prepare(
    `select id, chat_id as chat, space_id as space, message_id as message, body as said, reason, reported,
            (select email from users where id = substr(reported, 6)) as email, reporter,
            created_at as reportedAt, mailed_at as mailedAt
       from chat_reports where id = ?`,
  )
    .bind(id)
    .first<{ chat: string; message: string | null }>()
  if (!report) return null
  const message = report.message === null ? null : await messageIn(env, report.chat, report.message)
  return { ...report, writtenAt: message?.at ?? null, deleted: message?.deleted ?? null }
}
async function reaches(env: Env, chat: string, who: Who): Promise<boolean> {
  return (await reaching(env, chat)).some((one) => one.who === who)
}
function reportMail(reports: readonly Report[]) {
  const lines = reports.flatMap((one) => [
    `Report ${one.id}`,
    `At: ${new Date(one.created_at).toISOString()}`,
    `Reporter: ${one.reporter ? `account ${one.reporter}` : 'an account since deleted'}`,
    `Reported: ${one.reported}`,
    `Chat: ${one.chat_id} in space ${one.space_id}`,
    `Message: ${one.message_id ?? 'none, the person is reported'}`,
    `Open it with: node scripts/sync-flip.mjs report ${one.id} --sign-in admin@email`,
    '',
  ])
  const text = lines.join('\n')
  return {
    subject: oneLine(
      reports.length === 1 ? 'A chat report on Orden' : `${String(reports.length)} chat reports on Orden`,
    ),
    text,
    html: `<pre style="font-family:ui-monospace,monospace;font-size:13px;white-space:pre-wrap">${escape(text)}</pre>`,
  }
}
export async function mailReports(env: Env): Promise<number> {
  const to = env.CHAT_REPORTS_TO?.trim()
  if (!to) return 0
  const { results } = await env.DB.prepare(
    `select id, reporter, chat_id, space_id, message_id, reported, created_at
       from chat_reports where mailed_at is null order by created_at limit ?`,
  )
    .bind(MAILED_AT_ONCE)
    .all<Report>()
  if (!results.length || !(await mayMail(env, to, null)).ok) return 0
  const letter: Letter = { key: `reports/${newId()}`, to, message: reportMail(results), about: ['nothing', ''] }
  const mailed = env.DB.prepare(
    'update chat_reports set mailed_at = ? where mailed_at is null and id in (select value from json_each(?))',
  ).bind(now(), JSON.stringify(results.map((one) => one.id)))
  await env.DB.batch(withLetter(env, mailed, letter))
  await sendLetter(env, letter)
  return results.length
}
export async function sweepReports(env: Env, at: number): Promise<number> {
  const swept = await env.DB.prepare('delete from chat_reports where created_at < ?')
    .bind(at - KEPT_FOR)
    .run()
  return swept.meta.changes
}
safety.post('/:chat/reports', async (context) => {
  const env = context.env
  const { id: reporter } = context.get('user')
  const reached = await reachChat(env, context.get('who'), context.req.param('chat'))
  if (!reached) return context.json({ error: NO_SUCH_CHAT }, 404)
  const sent = await objectBody(context)
  const reason = sent?.reason ?? ''
  const named = sent?.message
  if (!sent || typeof reason !== 'string' || reason.length > LONGEST_REASON) {
    return context.json({ error: NOT_THAT }, 400)
  }
  if (named !== undefined && (typeof named !== 'string' || !/^[0-9A-Za-z_-]{1,64}$/.test(named))) {
    return context.json({ error: NOT_THAT }, 400)
  }
  let reported: Who
  let body = ''
  if (typeof named === 'string') {
    const message = await messageIn(env, reached.chat, named)
    if (!message) return context.json({ error: 'no such message' }, 404)
    reported = message.author
    body = message.body.slice(0, LONGEST_SNAPSHOT)
  } else {
    if (!isPerson(sent.who)) return context.json({ error: NOT_THAT }, 400)
    if (!(await reaches(env, reached.chat, sent.who))) return context.json({ error: 'no such member' }, 404)
    reported = sent.who
  }
  if (reported === `user:${reporter}`) return context.json({ error: NOT_THAT }, 400)
  if (!(await within(env, 'chat-reports', reporter))) {
    return context.json({ error: 'that is too many reports for now' }, 429)
  }
  const id = newId()
  await env.DB.prepare(
    `insert into chat_reports (id, reporter, chat_id, space_id, message_id, reported, reason, body, created_at)
     values (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, reporter, reached.chat, reached.space, named ?? null, reported, reason.trim(), body, now())
    .run()
  await mailReports(env)
  return context.json({ id }, 201)
})
