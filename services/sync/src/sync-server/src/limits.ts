import { EVENTS_A_MINUTE } from '@orden/chats/limits'
import { A_DAY, now } from './crypto'
import { TRY_IN_AN_HOUR } from './refused'
import type { Env } from './types'

const A_MINUTE = 60 * 1000
const AN_HOUR = 60 * A_MINUTE
const ONLY_ONCE = 10 * 365 * A_DAY
const LIMITS = {
  register: [20, AN_HOUR],
  'code-tries': [15, AN_HOUR],
  'address-code': [10, AN_HOUR],
  leaving: [10, AN_HOUR],
  waiting: [1, AN_HOUR],
  said: [600, AN_HOUR],
  'tree-ops': [600, A_MINUTE],
  'doc-push': [600, A_MINUTE],
  'doc-keep': [200, AN_HOUR],
  'pass-items': [600, A_MINUTE],
  'pass-invites': [100, AN_HOUR],
  'pass-people': [300, AN_HOUR],
  'pass-link': [300, AN_HOUR],
  'chat-events': [EVENTS_A_MINUTE, A_MINUTE],
  'chat-reports': [20, AN_HOUR],
  'machine-start': [6, AN_HOUR],
  'machine-session': [30, A_DAY],
  'usage-from': [60, AN_HOUR],
  usage: [500_000, A_DAY],
  'crash-from': [30, AN_HOUR],
  crashes: [5000, A_DAY],
  'feedback-from': [10, AN_HOUR],
  'feedback-by': [10, AN_HOUR],
  feedback: [500, A_DAY],
  'feedback-pictured': [200, A_DAY],
  mail: [20, AN_HOUR],
  'mail-to': [6, AN_HOUR],
  'mail-to-day': [24, A_DAY],
} satisfies Record<string, [most: number, window: number]>
const ADDRESSES_A_DAY = 500
export function machineOf(headers: { header(name: string): string | undefined }): string | null {
  const said = headers.header('cf-connecting-ip')?.trim()
  if (!said || said.length > 64) return null
  return said.includes(':') ? (networkOf(said) ?? said) : said
}
const GROUP = /^[0-9a-f]{1,4}$/
function networkOf(address: string): string | null {
  const plain = address.toLowerCase().split('%')[0] ?? ''
  const halves = plain.split('::')
  if (halves.length > 2) return null
  const groupsOf = (half: string | undefined) => (half ? half.split(':') : [])
  const head = groupsOf(halves[0])
  const tail = groupsOf(halves[1])
  const last = tail.at(-1) ?? head.at(-1)
  if (last?.includes('.')) return plain
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null
  const groups = [...head, ...Array<string>(Math.max(0, missing)).fill('0'), ...tail]
  if (!groups.every((one) => GROUP.test(one))) return null
  return `${groups
    .slice(0, 4)
    .map((one) => one.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}
async function counted(env: Env, scope: string, key: string, window: number): Promise<number> {
  await env.DB.prepare('delete from limits where until < ?').bind(now()).run()
  const row = await env.DB.prepare(
    `insert into limits (scope, key, count, until) values (?1, ?2, 1, ?3)
     on conflict(scope, key) do update set count = limits.count + 1
     returning count`,
  )
    .bind(scope, key, now() + window)
    .first<{ count: number }>()
  return row?.count ?? 1
}
export async function within(env: Env, scope: keyof typeof LIMITS, key: string | null): Promise<boolean> {
  if (key === null) return true
  const [most, window] = LIMITS[scope]
  return (await counted(env, scope, key, window)) <= most
}
export function once(env: Env, scope: string, key: string): D1PreparedStatement {
  return env.DB.prepare(
    'insert into limits (scope, key, count, until) values (?, ?, 1, ?) on conflict(scope, key) do nothing',
  ).bind(scope, key, now() + ONLY_ONCE)
}
async function uncount(env: Env, scope: string, key: string): Promise<void> {
  await env.DB.prepare('update limits set count = count - 1 where scope = ? and key = ? and count > 0')
    .bind(scope, key)
    .run()
}
async function withinTheDay(env: Env, address: string): Promise<boolean> {
  const day = Math.floor(now() / A_DAY)
  await env.DB.prepare('delete from mailed_days where day < ?').bind(day).run()
  const added = await env.DB.prepare(
    `insert into mailed_days (day, email)
     select ?1, ?2 where (select count(*) from mailed_days where day = ?1) < ?3
     on conflict do nothing`,
  )
    .bind(day, address, ADDRESSES_A_DAY)
    .run()
  if (added.meta.changes) return true
  const held = await env.DB.prepare('select 1 as one from mailed_days where day = ? and email = ?')
    .bind(day, address)
    .first<{ one: number }>()
  return !!held
}
const MAIL_A_DAY = 900
const SENT = 'mail-sent'
function thisHour(): string {
  return String(Math.floor(now() / AN_HOUR))
}
async function mailRunsOutFor(env: Env): Promise<number | null> {
  const row = await env.DB.prepare(
    `select coalesce(sum(count), 0) as sent, min(until) as first
       from limits where scope = ? and until >= ? and count > 0`,
  )
    .bind(SENT, now())
    .first<{ sent: number; first: number | null }>()
  if (!row || row.sent < MAIL_A_DAY) return null
  return Math.max(1, Math.ceil(((row.first ?? now()) - now()) / 1000))
}
const TOO_MUCH_TODAY = 'too much mail today - try again tomorrow'
export interface MailRefusal {
  error: string
  status: 429 | 503
  retryAfter: number | null
  aboutTheAddress: boolean
}
export async function mailCeilings(env: Env, address: string, machine: string | null): Promise<MailRefusal | null> {
  const refused = (error: string, aboutTheAddress: boolean): MailRefusal => ({
    error,
    status: 429,
    retryAfter: null,
    aboutTheAddress,
  })
  const wait = await mailRunsOutFor(env)
  if (wait !== null) return { error: TOO_MUCH_TODAY, status: 503, retryAfter: wait, aboutTheAddress: false }
  if (!(await within(env, 'mail', machine))) return refused('too many messages from here - try again later', false)
  if (!(await withinTheDay(env, address))) return refused(TOO_MUCH_TODAY, false)
  if (!(await within(env, 'mail-to', address))) return refused(TRY_IN_AN_HOUR, true)
  if (!(await within(env, 'mail-to-day', address))) return refused(TOO_MUCH_TODAY, true)
  await counted(env, SENT, thisHour(), A_DAY)
  return null
}
export async function mailNotSent(env: Env, address: string): Promise<void> {
  await uncount(env, 'mail-to', address)
  await uncount(env, 'mail-to-day', address)
  await uncount(env, SENT, thisHour())
}
