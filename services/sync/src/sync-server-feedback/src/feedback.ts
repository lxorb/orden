import { Hono } from 'hono'
import {
  type App,
  type Env,
  equals,
  escape,
  isHash,
  type Letter,
  machineOf,
  newId,
  now,
  oneLine,
  putOwed,
  randomToken,
  readBody,
  sendLetter,
  sha256,
  TRY_IN_AN_HOUR,
  within,
  withLetter,
} from '../../sync-server/src/api'
import { requireWhoever } from '../../sync-server-accounts/src/api'
import { MOST_DATA_URL, MOST_IMAGES, type Picture, pictureKey, pictureOf } from './feedback-images'
import { imagesOf, issueState, openIssue } from './feedback-issues'
import { reportPage } from './feedback-page'

const MOST = { text: 10_000, version: 64, platform: 120, log: 64 * 1024 } as const
const EMPTY = 'say what happened'
export const feedback = new Hono<App>()
feedback.post('/', async (context) => {
  const body = await readBody(context)
  const text = body.text('text', MOST.text)?.trim() ?? ''
  const version = body.text('version', MOST.version) ?? ''
  const platform = body.text('platform', MOST.platform) ?? ''
  const log = body.text('log', MOST.log) ?? ''
  const sent = body.texts('images', MOST_IMAGES, MOST_DATA_URL) ?? []
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!text) return context.json({ error: EMPTY }, 400)
  const pictures: Picture[] = []
  for (const one of sent) {
    const picture = pictureOf(one)
    if (typeof picture === 'string') return context.json({ error: picture }, 400)
    pictures.push(picture)
  }
  const who = await requireWhoever(context.env, context.req.header('authorization'))
  const user = who?.kind === 'user' ? who.user : null
  const env = context.env
  const allowed =
    (await within(env, 'feedback-from', machineOf(context.req))) &&
    (await within(env, 'feedback-by', user?.id ?? null)) &&
    (await within(env, 'feedback', 'all')) &&
    (await within(env, 'feedback-pictured', pictures.length ? 'all' : null))
  if (!allowed) return context.json({ error: TRY_IN_AN_HOUR }, 429)
  const id = newId()
  const at = now()
  const key = randomToken()
  const names = pictures.map(() => randomToken())
  const keys = names.map((name) => pictureKey(id, name))
  if (pictures.length) {
    await putOwed(env, keys, async () => {
      for (const [index, { bytes, type }] of pictures.entries()) {
        await env.NOTES.put(keys[index] ?? '', bytes, { httpMetadata: { contentType: type } })
      }
    })
  }
  const from = user ? user.email : 'somebody signed out'
  const letter: Letter | null = env.FEEDBACK_TO
    ? {
        key: `feedback/${id}`,
        to: env.FEEDBACK_TO,
        about: ['nothing', ''],
        message: { subject: feedbackSubject(text), ...feedbackMail({ from, text, version, platform, log }) },
      }
    : null
  const kept = env.DB.prepare(
    `insert into feedback (id, user_id, text, version, platform, log, created_at, status_hash)
       values (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(id, user?.id ?? null, text, version, platform, log, at, await sha256(key))
  await env.DB.batch([
    env.DB.prepare('delete from leftovers where what in (select value from json_each(?))').bind(JSON.stringify(keys)),
    ...withLetter(env, kept, letter),
    ...pictures.map((picture, index) =>
      env.DB.prepare(
        `insert into feedback_images (name, feedback_id, position, type, size, created_at)
           values (?, ?, ?, ?, ?, ?)`,
      ).bind(names[index] ?? '', id, index, picture.type, picture.bytes.length, at),
    ),
  ])
  const issue = openIssue(env, id)
  try {
    context.executionCtx.waitUntil(issue)
  } catch {
    await issue
  }
  await sendLetter(env, letter)
  return context.json({ ok: true, id, url: pageUrl(env, id, key) })
})
function pageUrl(env: Env, id: string, key: string): string {
  return `${env.APP_ORIGIN}/v1/feedback/${id}/${key}`
}
feedback.get('/images/:name', async (context) => {
  const name = context.req.param('name')
  if (!isHash(name)) return context.notFound()
  const row = await context.env.DB.prepare('select feedback_id, type from feedback_images where name = ?')
    .bind(name)
    .first<{ feedback_id: string; type: string }>()
  if (!row) return context.notFound()
  const object = await context.env.NOTES.get(pictureKey(row.feedback_id, name))
  if (!object) return context.notFound()
  return new Response(object.body, {
    headers: {
      'content-type': row.type,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'",
    },
  })
})
feedback.get('/:id/:key', async (context) => {
  const { id, key } = context.req.param()
  const env = context.env
  const row = isHash(key)
    ? await env.DB.prepare('select text, created_at, issue_number, status_hash from feedback where id = ?')
        .bind(id)
        .first<{
          text: string
          created_at: number
          issue_number: number | null
          status_hash: string | null
        }>()
    : null
  const found = !!row?.status_hash && equals(row.status_hash, await sha256(key))
  const html =
    row && found
      ? reportPage({
          text: row.text,
          sentAt: row.created_at,
          filed: row.issue_number !== null,
          state: row.issue_number === null ? null : await issueState(env, row.issue_number),
          images: await imagesOf(env, id),
        })
      : reportPage(null)
  return context.html(html, found ? 200 : 404, {
    'cache-control': 'no-store',
    'referrer-policy': 'no-referrer',
    'x-robots-tag': 'noindex',
    'content-security-policy': `default-src 'none'; img-src ${new URL(env.APP_ORIGIN).origin}; style-src 'unsafe-inline'`,
  })
})
export function feedbackSubject(text: string): string {
  const first = oneLine(text)
  return `Orden feedback: ${first.length > 60 ? `${first.slice(0, 59)}…` : first}`
}
export function feedbackMail(report: { from: string; text: string; version: string; platform: string; log: string }): {
  text: string
  html: string
} {
  const about = `From ${report.from}, Orden ${report.version || 'unknown'}, ${report.platform || 'unknown'}`
  const log = report.log || '(no log)'
  return {
    text: `${about}\n\n${report.text}\n\n--- recent app log ---\n${log}\n`,
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:14px;line-height:1.5;color:#1a1d23">
  <p style="color:#8a93a2">${escape(about)}</p>
  <p style="white-space:pre-wrap">${escape(report.text)}</p>
  <p style="color:#8a93a2;margin-top:22px">Recent app log</p>
  <pre style="font-size:12px;white-space:pre-wrap;color:#4a5160">${escape(log)}</pre>
</div>`,
  }
}
