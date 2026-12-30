import { unturned } from '@orden/markdown/note-name'
import type { Context } from 'hono'
import { escape } from './site/head'
import { now } from './crypto'
import { note } from './failed'
import { mailCeilings, mailNotSent, type MailRefusal } from './limits'
import type { Env } from './types'

const MAIL_GAP = 30 * 1000
export interface Mailable {
  ok: boolean
  refusal: MailRefusal | null
}
export async function mayMail(env: Env, address: string, machine: string | null): Promise<Mailable> {
  const last = await env.DB.prepare('select sent_at from mailed where email = ?')
    .bind(address)
    .first<{ sent_at: number }>()
  if (last && now() - last.sent_at < MAIL_GAP) return { ok: false, refusal: null }
  const refusal = await mailCeilings(env, address, machine)
  if (refusal) return { ok: false, refusal: refusal.aboutTheAddress ? null : refusal }
  await env.DB.prepare('delete from mailed where sent_at < ?')
    .bind(now() - MAIL_GAP)
    .run()
  await env.DB.prepare(
    `insert into mailed (email, sent_at) values (?, ?)
     on conflict(email) do update set sent_at = excluded.sent_at`,
  )
    .bind(address, now())
    .run()
  return { ok: true, refusal: null }
}
export function refusedMail(
  context: Context,
  refusal: { error: string; status: 400 | 429 | 503; retryAfter: number | null },
): Response {
  return context.json(
    { error: refusal.error },
    refusal.status,
    refusal.retryAfter ? { 'retry-after': String(refusal.retryAfter) } : {},
  )
}
export interface Message {
  subject: string
  text: string
  html: string
}
export interface CodeMail extends Message {
  readonly awaited: true
}
interface Mailer {
  send(to: string, subject: string, body: { text: string; html: string }): Promise<boolean>
}
export async function sendCodeMail(env: Env, to: string, mail: CodeMail): Promise<boolean> {
  if (await mailer(env).send(to, mail.subject, mail)) return true
  await mailNotSent(env, to)
  return false
}
export function sender(from: string): string | { name: string; email: string } {
  const parts = /^(.*)<([^<>\s]+@[^<>\s]+)>$/.exec(from.trim())
  if (!parts) return from.trim()
  const name = (parts[1] ?? '').trim().replace(/^"(.*)"$/, '$1')
  const email = parts[2] ?? ''
  return name ? { name, email } : email
}
export function mailer(env: Env): Mailer {
  const { EMAIL: binding, MAIL_FROM: from } = env
  return {
    async send(to, subject, { text, html }) {
      if (!binding || !from) {
        // eslint-disable-next-line no-console -- the log stands in for the mail
        console.log(`[mail] ${to} - ${subject}\n${text}`)
        return true
      }
      try {
        await binding.send({ from: sender(from), to, subject, text, html })
        return true
      } catch (error) {
        note('mail', error, null)
        return false
      }
    },
  }
}
function sheet(...lines: string[]): string {
  return `<div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:15px;color:#1a1d23">
${lines.map((line) => `  ${line}`).join('\n')}
</div>`
}
function grey(text: string): string {
  return `<p style="color:#8a93a2">${text}</p>`
}
function codeMail(code: string, subject: string, what: string, unasked: string): CodeMail {
  const spaced = `${code.slice(0, 3)} ${code.slice(3)}`
  return {
    awaited: true,
    subject,
    text: `${what} is ${spaced}. It expires in 10 minutes.\n\n${unasked}`,
    html: sheet(
      `<p>${what}:</p>`,
      `<p style="font-family:ui-monospace,monospace;font-size:30px;letter-spacing:.18em;font-weight:600">${spaced}</p>`,
      grey(`It expires in 10 minutes. ${unasked}`),
    ),
  }
}
export function codeMessage(code: string) {
  return codeMail(
    code,
    `${code} is your Orden code`,
    'Your sign-in code',
    'If you did not ask for it, ignore this message.',
  )
}
export function leavingMessage(code: string) {
  return codeMail(
    code,
    `${code} deletes your Orden account`,
    'Your code to delete your Orden account',
    'If you did not ask for it, somebody is signed in as you: end every other session in Settings, Account.',
  )
}
export function addressMessage(code: string) {
  return codeMail(
    code,
    `${code} adds this address to your Orden account`,
    'Your code to add this address to your Orden account',
    'If you did not ask for it, ignore this message.',
  )
}
export function addressMovedMessage(signsIn: string, undo: string) {
  const said = `Your Orden account now signs in with ${signsIn}.`
  const unasked = 'If you did not do this, put it back within 7 days. Every device will be signed out.'
  return {
    subject: 'Your Orden address was changed',
    text: `${said}\n\n${unasked}\n${undo}`,
    html: sheet(`<p>${escape(said)}</p>`, grey(unasked), `<p><a href="${escape(undo)}">Put my address back</a></p>`),
  }
}
function noticeMail(subject: string, said: string, unasked: string) {
  return { subject, text: `${said}\n\n${unasked}`, html: sheet(`<p>${escape(said)}</p>`, grey(unasked)) }
}
export function goneMessage() {
  return noticeMail(
    'Your Orden account has been deleted',
    'Your Orden account and everything it synced have been deleted. The notes on your devices are still there.',
    'If you did not do this, somebody had your mailbox: secure it first.',
  )
}
function leavingMail(day: string, ending: string) {
  return noticeMail(
    `Your Orden account will be deleted on ${day}`,
    `Your Orden account and everything it synced will be deleted on ${day}${ending} Sign in before then to keep it: signing in cancels the deletion. Nothing is deleted until that day.`,
    'If you did not ask for this, sign in to cancel it and then secure your mailbox.',
  )
}
export function leavingSetMessage(day: string) {
  return leavingMail(day, '. Every device has been signed out.')
}
export function leavingSoonMessage(day: string) {
  return leavingMail(day, ', as you asked.')
}
export function oneLine(value: string): string {
  return unturned(value).replace(/\s+/g, ' ').trim()
}
function letter(said: readonly string[], action: { label: string; href: string }) {
  const lines = said.map(unturned)
  const paragraphs = lines.map((line) => `  <p style="margin:0 0 14px">${escape(line)}</p>`).join('\n')
  return {
    text: [...lines, '', action.href].join('\n\n'),
    html: `<div style="font-family:ui-sans-serif,system-ui,sans-serif;font-size:15px;line-height:1.55;color:#1a1d23">
${paragraphs}
  <p style="margin:22px 0 0"><a href="${escape(action.href)}" style="display:inline-block;padding:10px 18px;border-radius:9px;background:#5b4be0;color:#fff;text-decoration:none;font-weight:600">${escape(action.label)}</a></p>
</div>`,
  }
}
export function inviteMessage(invite: {
  space: string
  from: string
  role: 'write' | 'read'
  link: string
  item?: string | null
}) {
  const what = invite.role === 'write' ? 'write in it' : 'read it'
  const named = invite.item ?? invite.space
  const kind = invite.item ? 'note' : 'space'
  return {
    subject: oneLine(`${invite.from} shared ${named} with you`),
    ...letter(
      [
        `${invite.from} shared the ${kind} ${named} with you on Orden, and you can ${what}.`,
        'Open it below. Orden emails you a code to check the address, and asks for nothing else.',
      ],
      { label: `Open the ${kind}`, href: invite.link },
    ),
  }
}
export function fixedMessage(report: string, version: string, link: string) {
  const said = oneLine(report.replace(/\p{Cc}/gu, ' '))
  const quoted = said.replace(/^(.{119}).{2,}$/u, '$1…')
  return {
    subject: 'Your Orden report is fixed',
    ...letter(
      [
        `You wrote to us: “${quoted}”`,
        `This is fixed in Orden ${version}. Thank you for telling us.`,
        'You get this one email because you were signed in when you sent the report.',
      ],
      { label: `What is new in Orden ${version}`, href: link },
    ),
  }
}
export function requestMessage(request: { space: string; who: string; link: string }) {
  return {
    subject: oneLine(`${request.who} would like to join ${request.space}`),
    ...letter([`${request.who} followed your link to ${request.space} and is waiting to be let in.`], {
      label: 'Open Orden',
      href: request.link,
    }),
  }
}
