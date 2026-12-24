import { A_DAY, now, randomToken, sha256 } from './crypto'
import { mailer, type Message } from './email'
import { note } from './failed'
import type { Env } from './types'

const SCOPE = 'letter'
const KEPT_FOR = 30 * A_DAY
const TRY_AGAIN_AFTER = 5 * 60 * 1000
const MOST_TRIES = 10
const AT_ONCE = 50
export const TOKEN = '{token}'
const LINKED = {
  undo: `insert into cached (scope, key, value, until)
    select scope, ?3, value, until from cached where scope = 'address-undo' and key = ?1 and changes() > 0
    returning 1`,
  invite: `update space_members set invite_hash = ?3
    where space_id = ?1 ->> 0 and item = ?1 ->> 1 and email = ?2 and invite_hash is not null and changes() > 0
      and exists (select 1 from spaces s where s.id = space_id and s.deleted = 0)
    returning 1`,
}
const ABOUT = {
  ...LINKED,
  nothing: 'select ?3',
  account: 'select ?3 from users where id = ?1 and email = ?2',
  leaving: "select ?3 from users where email = ?2 and id || '/' || delete_after = ?1",
  request: `select ?3 from spaces s join users u on u.id = s.user_id and u.email = ?2
    where s.id = ?1 ->> 0 and s.deleted = 0
      and (exists (select 1 from space_requests where space_id = s.id and item = ?1 ->> 1 and email = ?1 ->> 2)
        or exists (select 1 from guest_members where space_id = s.id and item = ?1 ->> 1 and guest_id = ?1 ->> 2
          and joined_at is null and declined_at is null))`,
}
export interface Letter {
  key: string
  to: string
  message: Message
  about: readonly [kind: keyof typeof ABOUT, which: string]
}
interface Owed extends Omit<Letter, 'key'> {
  tries: number
  due: number
}
export const nextTry = (at: number, tries: number): number => at + TRY_AGAIN_AFTER * 2 ** tries
export function withLetter(env: Env, change: D1PreparedStatement, letter: Letter | null): D1PreparedStatement[] {
  if (!letter) return [change]
  const { key, ...said } = letter
  const owed: Owed = { ...said, tries: 0, due: now() }
  return [
    change,
    env.DB.prepare(
      'insert or replace into cached (scope, key, value, until) select ?1, ?2, ?3, ?4 where changes() > 0',
    ).bind(SCOPE, key, JSON.stringify(owed), now() + KEPT_FOR),
  ]
}
export async function sendLetters(env: Env, at: number, only: string | null = null): Promise<void> {
  const { results } = await env.DB.prepare(
    `select key, value from cached
      where scope = ?1 and (?2 is null or key = ?2) and json_extract(value, '$.due') <= ?3
      order by json_extract(value, '$.due') limit ?4`,
  )
    .bind(SCOPE, only, at, AT_ONCE)
    .all<{ key: string; value: string }>()
  for (const { key, value } of results) {
    const owed = JSON.parse(value) as Owed
    const [kind, which] = owed.about
    const token = randomToken()
    const next: Owed = { ...owed, tries: owed.tries + 1, due: nextTry(Math.max(at, now()), owed.tries) }
    const trying = JSON.stringify(next)
    const [claimed, stands] = await env.DB.batch([
      env.DB.prepare('update cached set value = ?4 where scope = ?1 and key = ?2 and value = ?3').bind(
        SCOPE,
        key,
        value,
        trying,
      ),
      env.DB.prepare(ABOUT[kind]).bind(which, owed.to, await sha256(token)),
    ])
    if (!claimed?.meta.changes) continue
    const { subject, text, html } = owed.message
    const filled = (said: string) => (kind in LINKED ? said.replaceAll(TOKEN, token) : said)
    const body = { text: filled(text), html: filled(html) }
    const settled = !stands?.results.length || (await mailer(env).send(owed.to, subject, body))
    if (!settled && next.tries < MOST_TRIES) continue
    await env.DB.prepare('delete from cached where scope = ? and key = ? and value = ?').bind(SCOPE, key, trying).run()
    if (!settled) note('letter', new Error(`given up after ${MOST_TRIES} tries`), key.split('/')[0] ?? null)
  }
}
export async function sendLetter(env: Env, letter: Letter | null): Promise<void> {
  if (letter) await sendLetters(env, now(), letter.key).catch((error: unknown) => note('letter', error, null))
}
