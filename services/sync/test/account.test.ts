import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { KEPT_FOR, sweepLeaving } from '../src/sync-server-accounts/src/account'
import { sessionFor, verifyCode } from '../src/sync-server-accounts/src/auth'
import { finishErasing } from '../src/sync-server-engine/src/api'
import { NO_SECOND_FACTOR } from '../src/sync-server/src/api'
import { type Answer, call, file, joined, mail, signIn, stored, type TestEnv, testEnv, pastGuest } from './harness'

interface LeavingView {
  resendIn?: number
  second?: boolean
  possible?: boolean
  ticket?: string
  ok?: boolean
  gone?: boolean
  deleteAfter?: number
  deletionCancelled?: boolean
  error?: string
  token?: string
  user?: { id: string; email: string }
  space?: { id: string }
  spaces?: { id: string; name: string }[]
  deleted?: string[]
  note?: { id: string; version: number }
  notes?: { id: string; path: string }[]
  members?: { email: string | null }[]
}
const ME = 'leaving@example.com'
const OTHER = 'staying@example.com'
const A_DAY = 24 * 60 * 60 * 1000
let env: TestEnv
let token: string
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, ME)
})
afterEach(() => env.close())
async function askToLeave(as = token): Promise<{ answer: Answer<LeavingView>; code: string; mailed: string }> {
  const answers: Answer<LeavingView>[] = []
  const mailed = await mail(async () => {
    answers.push(await call<LeavingView>(env, '/v1/account/delete/code', { token: as, body: {} }))
  })
  const found = /(\d{3}) (\d{3})/.exec(mailed)
  const answer = answers[0]
  if (!answer) throw new Error('step one answered nothing')
  return { answer, code: found ? `${found[1]}${found[2]}` : '', mailed }
}
const verify = (code: string, as = token) =>
  call<LeavingView>(env, '/v1/account/delete/verify', { token: as, body: { code } })
const confirm = (ticket: string | undefined, as = token) =>
  call<LeavingView>(env, '/v1/account', { method: 'DELETE', token: as, body: ticket === undefined ? {} : { ticket } })
async function ticketFor(as = token): Promise<string> {
  const { code } = await askToLeave(as)
  return (await verify(code, as)).json.ticket ?? ''
}
const ask = async (as = token) => await confirm(await ticketFor(as), as)
async function leave(as = token): Promise<void> {
  expect((await ask(as)).status).toBe(200)
  await sweepLeaving(env, Date.now() + KEPT_FOR + A_DAY)
}
const gone = async (ticket: string) => (await call<LeavingView>(env, '/v1/account/left', { body: { ticket } })).json
const held = (email = ME) =>
  env.db.prepare('select delete_after, delete_warned_at from users where email = ?').get(email) as
    { delete_after: number | null; delete_warned_at: number | null } | undefined
const many = (table: string) => (env.db.prepare(`select count(*) as many from ${table}`).get() as { many: number }).many
async function codeFor(email: string): Promise<string> {
  const code = /(\d{3}) (\d{3})/.exec(await mail(() => call(env, '/v1/auth/code', { body: { email } })))
  return `${code?.[1]}${code?.[2]}`
}
const enter = (email: string, code: string | undefined) =>
  call<LeavingView>(env, '/v1/auth/verify', { body: { email, code } })
const signInSaying = async (email: string) => (await enter(email, await codeFor(email))).json
const wrong = (code: string) => code.replace(/^./, (digit) => String((Number(digit) + 1) % 10))
const me = (as = token) => call<LeavingView>(env, '/v1/me', { token: as })
const idOf = async (as = token) => (await me(as)).json.user?.id ?? ''
async function spaceOf(name: string, as = token): Promise<string> {
  return (await call<LeavingView>(env, '/v1/spaces', { token: as, body: { name } })).json.space?.id ?? ''
}
const spacesOf = async (as: string) => (await call<LeavingView>(env, '/v1/spaces', { token: as })).json.spaces ?? []
async function write(space: string, path: string, content: string, as = token) {
  const made = await call<LeavingView>(env, `/v1/spaces/${space}/notes`, { token: as, body: { path, content } })
  expect(made.status).toBe(201)
  return made.json.note ?? { id: '', version: 0 }
}
async function openLink(space: string, note: string, role: string, mode: string, as: string): Promise<string> {
  const made = await call<{ link?: { url: string } }>(env, `/v1/spaces/${space}/share/link?item=${note}`, {
    method: 'PUT',
    token: as,
    body: { role, mode },
  })
  return /\/join\/([a-f0-9]+)/.exec(made.json.link?.url ?? '')?.[1] ?? ''
}
async function theirSpace(role: 'read' | 'write' = 'write'): Promise<{ other: string; theirs: string }> {
  const other = await signIn(env, OTHER)
  const theirs = await spaceOf('Theirs', other)
  await joined(env, other, theirs, ME, role, { as: token })
  return { other, theirs }
}
interface Blob {
  hash: string
  bytes: Uint8Array
}
const upload = (blob: Blob, type = 'image/png', as = token) =>
  call(env, `/v1/blobs/${blob.hash}`, {
    method: 'PUT',
    token: as,
    raw: blob.bytes,
    headers: { 'content-type': type },
  })
function pdf(words: string): Blob {
  const bytes = new TextEncoder().encode(`%PDF-1.4\n${words}\n%%EOF\n`)
  return { bytes, hash: createHash('sha256').update(bytes).digest('hex') }
}
const urlOf = ({ hash }: Blob) => `https://orden.so/i/${hash}.png`
async function hang(space: string, paper: Blob): Promise<string> {
  const { id } = await write(space, 'Lecture.pages', '{}')
  await upload(paper, 'application/pdf')
  await call(env, `/v1/notes/${id}/paper`, { method: 'PUT', token, body: { hash: paper.hash } })
  return id
}
const holders = ({ hash }: Blob) =>
  (env.db.prepare('select user_id from blobs where hash = ?').all(hash) as { user_id: string }[]).map(
    (one) => one.user_id,
  )
describe('the door', () => {
  test('a session alone deletes nothing', async () => {
    expect((await confirm(undefined)).status).toBe(400)
    expect((await confirm('f'.repeat(64))).status).toBe(400)
    expect((await me()).status).toBe(200)
  })
  test('mails a fresh code to the account’s own address, saying what it is for and how long the account is kept', async () => {
    const { answer, code, mailed } = await askToLeave()
    expect(answer.status).toBe(200)
    expect(answer.json).toMatchObject({ keptDays: 30 })
    expect(KEPT_FOR).toBe(30 * A_DAY)
    expect(code).toMatch(/^\d{6}$/)
    expect(mailed).toContain(ME)
    expect(mailed).toContain('delete your Orden account')
  })
  test('refuses a wrong code, somebody else’s and one already used', async () => {
    const theirs = await askToLeave(await signIn(env, OTHER))
    const { code } = await askToLeave()
    const refused = await verify(wrong(code))
    expect(refused.status).toBe(400)
    expect(refused.json.ticket).toBeUndefined()
    expect((await verify(theirs.code)).status).toBe(400)
    expect((await verify(code)).status).toBe(200)
    expect((await verify(code)).status).toBe(400)
  })
  test('afterwards the ticket alone can ask whether it went, so a lost answer is not guessed at', async () => {
    const ticket = await ticketFor()
    expect(await gone(ticket)).toEqual({ gone: false })
    expect((await confirm(ticket)).status).toBe(200)
    expect((await confirm(ticket)).status).toBe(401)
    expect(await gone(ticket)).toEqual({ gone: true, deleteAfter: held()?.delete_after })
    expect(await gone('f'.repeat(64))).toEqual({ gone: false })
  })
  test('a session ended elsewhere deletes nothing, and the ticket says so', async () => {
    const ticket = await ticketFor()
    await call(env, '/v1/auth/signout', { token, body: {} })
    expect((await confirm(ticket)).status).toBe(401)
    expect(await gone(ticket)).toEqual({ gone: false })
    expect(held()?.delete_after).toBeNull()
  })
  test('a ticket runs out', async () => {
    const ticket = await ticketFor()
    env.db.exec("update cached set until = 1 where scope = 'leaving'")
    expect((await confirm(ticket)).status).toBe(400)
    expect(held()?.delete_after).toBeNull()
  })
  test('somebody else’s ticket deletes nobody', async () => {
    const other = await signIn(env, OTHER)
    const ticket = await ticketFor()
    expect((await confirm(ticket, other)).status).toBe(400)
    expect(held(OTHER)?.delete_after).toBeNull()
    expect(held()?.delete_after).toBeNull()
    expect((await confirm(ticket)).status).toBe(200)
    expect((await me(other)).status).toBe(200)
  })
  test('is shut to a guest and to a program', async () => {
    const minted = await call<LeavingView>(env, '/v1/mcp/token', { token, body: { readOnly: false } })
    const guest = (await pastGuest(env, await spaceOf('Open'))).token
    for (const as of [minted.json.token ?? '', guest]) {
      expect((await call(env, '/v1/account/delete/code', { token: as, body: {} })).status).toBe(403)
      expect((await verify('123456', as)).status).toBe(403)
      expect((await confirm('x', as)).status).toBe(403)
    }
  })
  test('counts every ask, and stops at ten an hour', async () => {
    for (let ask = 0; ask < 10; ask++) {
      expect((await call(env, '/v1/account/delete/code', { token, body: {} })).status).toBe(200)
    }
    expect((await call(env, '/v1/account/delete/code', { token, body: {} })).status).toBe(429)
    expect((await verify('123456')).status).toBe(429)
  })
})
describe('thirty days to change its mind', () => {
  test('asking sets the day thirty days on and deletes nothing', async () => {
    const before = Date.now()
    await write(await spaceOf('Work'), 'plan.md', '# Plan\n')
    const rows = () => ['users', 'spaces', 'notes', 'space_members', 'blobs', 'devices', 'leftovers'].map(many)
    const was = rows()
    const objects = env.keys().length
    const answer = await ask()
    expect(answer.json.ok).toBe(true)
    expect(answer.json.deleteAfter).toBeGreaterThanOrEqual(before + KEPT_FOR)
    expect(answer.json.deleteAfter).toBeLessThanOrEqual(Date.now() + KEPT_FOR)
    expect(held()?.delete_after).toBe(answer.json.deleteAfter)
    expect(rows()).toEqual(was)
    expect(env.keys().length).toBe(objects)
  })
  test('asking signs every device out and ends every program’s way in, of this account alone', async () => {
    const id = await idOf()
    const elsewhere = await signIn(env, ME)
    const program = async (as: string) =>
      (await call<LeavingView>(env, '/v1/mcp/token', { token: as, body: { readOnly: false } })).json.token ?? ''
    const mine = await program(token)
    const theirs = await program(await signIn(env, OTHER))
    env.db
      .prepare(
        `insert into oauth_grants
           (id, user_id, client_id, client_name, read_only, access_hash, access_expires_at, refresh_hash, created_at)
         values ('g', ?, 'c', 'Client', 0, 'a', 9e15, 'r', 1)`,
      )
      .run(id)
    env.db
      .prepare(
        `insert into oauth_codes (code_hash, client_id, user_id, redirect_uri, challenge, read_only, expires_at)
         values ('h', 'c', ?, 'https://client.example/back', 'x', 0, 9e15)`,
      )
      .run(id)
    expect((await call(env, '/v1/spaces', { token: mine })).status).toBe(200)
    await ask()
    for (const as of [token, elsewhere, mine]) expect((await call(env, '/v1/spaces', { token: as })).status).toBe(401)
    for (const table of ['sessions', 'mcp_tokens', 'oauth_grants', 'oauth_codes']) {
      expect(many(`${table} where user_id = '${id}'`), table).toBe(0)
    }
    expect((await call(env, '/v1/spaces', { token: theirs })).status).toBe(200)
  })
  test('asking is one step: where any part of it fails nothing has changed, and the same ticket still works', async () => {
    const ticket = await ticketFor()
    env.db.exec("create trigger down before delete on sessions begin select raise(abort, 'down'); end")
    expect((await confirm(ticket)).status).toBe(500)
    expect(env.db.prepare('select delete_after from users where email = ?').get(ME)).toEqual({ delete_after: null })
    env.db.exec('drop trigger down')
    expect((await confirm(ticket)).status).toBe(200)
  })
  test('asking mails the day to the address, however much mail that address had', async () => {
    const ticket = await ticketFor()
    const said = await mail(() => confirm(ticket))
    expect(said).toContain(ME)
    expect(said).toContain('will be deleted on')
    expect(said).toContain('signing in cancels the deletion')
    expect(said).not.toContain('has been deleted')
    token = await signIn(env, ME)
    const again = await ticketFor()
    env.db.prepare("insert or replace into limits (scope, key, count, until) values ('mail-to', ?, 99, 9e15)").run(ME)
    const told = await mail(async () => expect((await confirm(again)).status).toBe(200))
    expect(told).toContain('will be deleted on')
    expect(held()?.delete_after).toBeGreaterThan(Date.now())
  })
  test('the nights before the day delete nothing', async () => {
    const before = await idOf()
    const day = (await ask()).json.deleteAfter ?? 0
    for (const at of [Date.now(), day - 29 * A_DAY, day - 4 * A_DAY, day - A_DAY, day - 1]) {
      await sweepLeaving(env, at)
    }
    expect(held()?.delete_after).toBe(day)
    expect(many('spaces')).toBe(1)
    expect(await idOf(await signIn(env, ME))).toBe(before)
  })
  test('signing in before the day cancels it and says so once, and signing in to another account does not', async () => {
    const before = await idOf()
    await ask()
    expect((await signInSaying(OTHER)).deletionCancelled).toBeUndefined()
    expect(held()?.delete_after).not.toBeNull()
    const session = await signInSaying(ME)
    expect(session.deletionCancelled).toBe(true)
    expect(session.user?.id).toBe(before)
    expect(held()).toEqual({ delete_after: null, delete_warned_at: null })
    await sweepLeaving(env, Date.now() + KEPT_FOR + A_DAY)
    expect((await me(session.token)).status).toBe(200)
    expect((await signInSaying(ME)).deletionCancelled).toBeUndefined()
  })
  test('a code mailed before the deletion, to either address, cannot cancel it, and one asked for after it can', async () => {
    const second = 'second@example.com'
    env.db.prepare('insert into user_addresses (email, user_id, created_at) values (?, ?, 1)').run(second, await idOf())
    const ticket = await ticketFor()
    const codes = [await codeFor(ME), await codeFor(second)]
    const day = (await confirm(ticket)).json.deleteAfter
    expect([(await enter(ME, codes[0])).status, (await enter(second, codes[1])).status]).toEqual([400, 400])
    expect([held()?.delete_after, many('sessions')]).toEqual([day, 0])
    expect((await signInSaying(second)).deletionCancelled).toBe(true)
  })
  test('a sign-in whose code was taken just before the deletion makes no session and does not cancel it', async () => {
    const ticket = await ticketFor()
    const taken = await verifyCode(env, ME, await codeFor(ME))
    if ('error' in taken) throw new Error(taken.error)
    const day = (await confirm(ticket)).json.deleteAfter
    expect(await sessionFor(env, taken.user, taken.code)).toBeNull()
    expect([held()?.delete_after, many('sessions')]).toEqual([day, 0])
  })
  test('signing out everywhere ends the codes mailed before it too, and a sign-in that was under way', async () => {
    const before = await codeFor(ME)
    const taken = await verifyCode(env, ME, before)
    if ('error' in taken) throw new Error(taken.error)
    expect((await call(env, '/v1/sessions', { method: 'DELETE', token })).status).toBe(200)
    expect((await enter(ME, before)).status).toBe(400)
    expect(await sessionFor(env, taken.user, taken.code)).toBeNull()
    expect((await signInSaying(ME)).token).toBeDefined()
  })
  test('a second try of the same deletion does nothing once the first was done and a sign-in cancelled it', async () => {
    const ticket = await ticketFor()
    let again = ''
    env.beforeBatch(/update users set delete_after = \?/, async () => {
      expect((await confirm(ticket)).status).toBe(200)
      again = await signIn(env, ME)
    })
    expect((await confirm(ticket)).status).toBe(400)
    expect(held()?.delete_after).toBeNull()
    expect((await me(again)).status).toBe(200)
  })
  test('an old ticket does not ask again after the sign-in', async () => {
    const ticket = await ticketFor()
    expect((await confirm(ticket)).status).toBe(200)
    expect((await confirm(ticket, await signIn(env, ME))).status).toBe(400)
    expect(held()?.delete_after).toBeNull()
  })
  test('a few days before the day one mail warns, once, on a night it may be sent', async () => {
    const day = (await ask()).json.deleteAfter ?? 0
    const night = (before: number) => mail(() => sweepLeaving(env, day - before * A_DAY))
    expect(await night(4)).toBe('')
    env.db.prepare("insert or replace into limits (scope, key, count, until) values ('mail-to', ?, 99, ?)").run(ME, day)
    expect(await night(3)).toBe('')
    expect(held()?.delete_warned_at).toBeNull()
    env.db.exec("delete from limits where scope = 'mail-to'")
    const warned = await night(2)
    expect(warned).toContain(ME)
    expect(warned).toContain('will be deleted on')
    expect(await night(1)).toBe('')
    expect(held()?.delete_after).toBe(day)
  })
  test('asking again after a sign-in starts thirty new days and warns again', async () => {
    const day = (await ask()).json.deleteAfter ?? 0
    await sweepLeaving(env, day - 2 * A_DAY)
    expect(held()?.delete_warned_at).not.toBeNull()
    token = await signIn(env, ME)
    env.db.exec('delete from limits')
    expect((await ask()).json.deleteAfter).toBeGreaterThanOrEqual(day)
    expect(held()?.delete_warned_at).toBeNull()
  })
  test('its shared space reads on for a member and a guest until the day, and is gone after it', async () => {
    const other = await signIn(env, OTHER)
    const mine = await spaceOf('Mine')
    const { id: note } = await write(mine, 'shared.md', 'x')
    await joined(env, token, mine, OTHER, 'read', { as: other })
    const link = await openLink(mine, note, 'read', 'open', token)
    const guest = await call<{ token: string }>(env, `/v1/join/${link}`, { method: 'POST', body: { name: 'Guest' } })
    const reads = async () => {
      const both = [other, guest.json.token].map((as) => call(env, `/v1/notes/${note}`, { token: as }))
      return (await Promise.all(both)).map((one) => one.status === 200)
    }
    await ask()
    await sweepLeaving(env, Date.now() + KEPT_FOR - A_DAY)
    expect(await reads()).toEqual([true, true])
    expect((await spacesOf(other)).map((one) => one.id)).toContain(mine)
    expect(many(`space_links where space_id = '${mine}'`)).toBe(1)
    await sweepLeaving(env, Date.now() + KEPT_FOR + A_DAY)
    expect(await reads()).toEqual([false, false])
    expect((await spacesOf(other)).map((one) => one.id)).not.toContain(mine)
  })
  test('who signs in while the night works through its list keeps the account, and one that is being erased lets nobody in', async () => {
    await ask()
    const day = held()?.delete_after ?? 0
    const taken = await verifyCode(env, ME, await codeFor(ME))
    if ('error' in taken) throw new Error(taken.error)
    env.justBefore(/select blog_domain as domain from spaces/, () => {
      env.db.exec('update users set delete_after = null')
    })
    await sweepLeaving(env, day)
    expect(held()?.delete_after).toBeNull()
    expect(many('leftovers')).toBe(0)
    env.db.prepare('update users set delete_after = ?').run(day)
    env.db.exec("create trigger down before delete on users begin select raise(abort, 'down'); end")
    await sweepLeaving(env, day)
    expect(await sessionFor(env, taken.user, taken.code)).toBeNull()
    env.db.exec('drop trigger down')
    await finishErasing(env, day)
    expect(held()).toBeUndefined()
  })
  test('an erasing that broke off is not taken up again once the account is no longer due', async () => {
    env.db.prepare("insert into leftovers (what, since) values ('accounts/' || ?, 1)").run(await idOf())
    await finishErasing(env)
    expect([held()?.delete_after, many('leftovers')]).toEqual([null, 0])
  })
  test('the nightly job is what deletes', async () => {
    const worker = (await import('../src/index')).default
    await ask()
    env.db.exec('update users set delete_after = 1 where delete_after is not null')
    const waiting: Promise<unknown>[] = []
    const context = {
      waitUntil: (work: Promise<unknown>) => waiting.push(work),
      passThroughOnException: () => undefined,
    }
    worker.scheduled({} as ScheduledEvent, env, context as unknown as ExecutionContext)
    await Promise.all(waiting)
    expect(held()).toBeUndefined()
  })
})
describe('what is left', () => {
  test('nothing of the account, its address is told, and signs up as somebody new', async () => {
    const before = await idOf()
    const space = await spaceOf('Work')
    await write(space, 'plan.md', '# Plan\n')
    const had = await spacesOf(token)
    expect(had.map((one) => one.name)).toEqual(['Notes', 'Work'])
    expect(env.keys().some((key) => key.includes(space))).toBe(true)
    const day = (await ask()).json.deleteAfter ?? 0
    const receipt = await mail(() => sweepLeaving(env, day))
    expect(receipt).toContain(ME)
    expect(receipt).toContain('Your Orden account has been deleted')
    expect(held()).toBeUndefined()
    expect(many('leftovers')).toBe(0)
    expect(many(`limits where key = '${ME}'`)).toBe(0)
    expect(env.keys().filter((key) => had.some((one) => key.includes(one.id)))).toEqual([])
    const again = await signIn(env, ME)
    expect(await idOf(again)).not.toBe(before)
    const listed = await call<LeavingView>(env, '/v1/spaces', { token: again })
    expect(listed.json.spaces?.map((one) => one.name)).toEqual(['Notes'])
    expect(listed.json.deleted).toEqual([])
  })
  test('a space somebody shared with it stays theirs, with its notes, and it is a member until the day', async () => {
    const { other, theirs } = await theirSpace()
    await write(theirs, 'mine in theirs.md', 'written by the one leaving')
    const members = async () =>
      (await call<LeavingView>(env, `/v1/spaces/${theirs}/share`, { token: other })).json.members?.map(
        (one) => one.email,
      )
    await ask()
    expect(await members()).toContain(ME)
    await sweepLeaving(env, Date.now() + KEPT_FOR + A_DAY)
    expect(await members()).not.toContain(ME)
    const changes = await call<LeavingView>(env, `/v1/spaces/${theirs}/changes?since=0`, { token: other })
    expect(changes.json.notes?.map((one) => one.path)).toContain('mine in theirs.md')
  })
  test('a guest that only said it was at its address keeps its way in, not the address', async () => {
    const other = await signIn(env, OTHER)
    const theirs = await spaceOf('Theirs', other)
    const { id: note } = await write(theirs, 'a.md', 'x', other)
    const link = await openLink(theirs, note, 'write', 'approval', other)
    const asked = await call<{ token: string }>(env, `/v1/join/${link}`, { method: 'POST', body: { email: ME } })
    const { id } = env.db.prepare('select id from guests where email = ?').get(ME) as { id: string }
    await call(env, `/v1/spaces/${theirs}/share/guests/${id}?item=${note}`, { method: 'POST', token: other })
    await leave()
    expect((await call(env, `/v1/notes/${note}`, { token: asked.json.token })).status).toBe(200)
    expect(env.db.prepare('select email from guests where id = ?').get(id)).toEqual({ email: null })
  })
  test('a picture another account holds too stays; its own goes', async () => {
    const other = await signIn(env, OTHER)
    const [both, alone] = [file(3, 1), file(3, 2)]
    await upload(both)
    await upload(both, 'image/png', other)
    await upload(alone)
    await leave()
    expect(await stored(env, both.hash)).toBe(200)
    expect(await stored(env, alone.hash)).toBe(404)
  })
  test.each(['writes in', 'only reads', 'was taken out of', 'left'])(
    'a picture and a paper in a space it %s are handed to that space’s owner',
    async (now) => {
      const { other, theirs } = await theirSpace()
      const [pasted, paper] = [file(3, 4), pdf('a lecture')]
      await upload(pasted)
      await write(theirs, 'with a picture.md', `![](${urlOf(pasted)})`)
      const pages = await hang(theirs, paper)
      const member = `/v1/spaces/${theirs}/share/members/${encodeURIComponent(ME)}`
      const changed = {
        'writes in': null,
        'only reads': () => call(env, member, { method: 'PATCH', token: other, body: { role: 'read' } }),
        'was taken out of': () => call(env, member, { method: 'DELETE', token: other }),
        left: () => call(env, `/v1/spaces/${theirs}/share/me`, { method: 'DELETE', token }),
      }[now]
      if (changed) expect((await changed()).status).toBe(200)
      await leave()
      const owner = [await idOf(other)]
      expect(holders(pasted)).toEqual(owner)
      expect(holders(paper)).toEqual(owner)
      expect(await stored(env, pasted.hash)).toBe(200)
      expect((await call(env, `/v1/notes/${pages}/paper`, { token: other })).status).toBe(200)
    },
  )
  test('a picture a stranger held too is handed over when the stranger goes', async () => {
    const { other, theirs } = await theirSpace()
    const stranger = await signIn(env, 'stranger@example.com')
    const picture = file(3, 11)
    await upload(picture)
    await upload(picture, 'image/png', stranger)
    await write(theirs, 'with a picture.md', `![](${urlOf(picture)})`)
    await leave()
    await leave(stranger)
    expect(await stored(env, picture.hash)).toBe(200)
    expect(holders(picture)).toEqual([await idOf(other)])
  })
  test('a picture a stranger holds as a PDF is handed over all the same', async () => {
    const { theirs } = await theirSpace()
    const stranger = await signIn(env, 'stranger@example.com')
    const picture = file(3, 14)
    await upload(picture)
    await upload(picture, 'application/pdf', stranger)
    await write(theirs, 'with a picture.md', `![](${urlOf(picture)})`)
    await leave()
    await call(env, `/v1/blobs/${picture.hash}`, { method: 'DELETE', token: stranger })
    expect(await stored(env, picture.hash)).toBe(200)
  })
  test('a picture taken out of the owner’s note again is not handed over', async () => {
    const { theirs } = await theirSpace()
    const picture = file(3, 12)
    await upload(picture)
    const note = await write(theirs, 'with a picture.md', `![](${urlOf(picture)})`)
    const edited = await call(env, `/v1/notes/${note.id}`, {
      method: 'PUT',
      token,
      body: { content: 'no picture now', baseVersion: note.version },
    })
    expect(edited.status).toBe(200)
    await leave()
    expect(holders(picture)).toEqual([])
    expect(await stored(env, picture.hash)).toBe(404)
  })
  test('a picture in a note not yet read by the sweep is found in its body', async () => {
    const { other, theirs } = await theirSpace()
    const picture = file(3, 13)
    await upload(picture)
    const note = await write(theirs, 'with a picture.md', `![](${urlOf(picture)})`)
    env.db.prepare('delete from note_pictures where note_id = ?').run(note.id)
    env.db.prepare('update notes set front_rev = 1 where id = ?').run(note.id)
    await leave()
    expect(holders(picture)).toEqual([await idOf(other)])
  })
  test('a paper whose hash a stranger writes in a note is not handed to them', async () => {
    const stranger = await signIn(env, OTHER)
    const paper = pdf('private')
    await hang(await spaceOf('Mine'), paper)
    const named = `see \`/i/${paper.hash}\` and /i/${paper.hash} there ![](${urlOf(paper)})`
    await write(await spaceOf('Theirs', stranger), 'n.md', named, stranger)
    await leave()
    expect(holders(paper)).toEqual([])
  })
  test.each(['a notebook', 'a space'])('a paper in %s emptied for good is not handed over', async (what) => {
    const { other, theirs } = await theirSpace()
    const paper = pdf('emptied')
    let [path, trashed] = [`/v1/spaces/${theirs}`, `/v1/trash/spaces/${theirs}`]
    if (what === 'a notebook') {
      const pages = await hang(theirs, paper)
      ;[path, trashed] = [`/v1/notes/${pages}`, `/v1/trash/notes/${pages}`]
    } else {
      await upload(paper, 'application/pdf')
      const listed = await call(env, `/v1/spaces/${theirs}/files`, {
        method: 'PUT',
        token,
        body: { files: [{ path: 'a.pdf', hash: paper.hash }] },
      })
      expect(listed.status).toBe(200)
    }
    await call(env, path, { method: 'DELETE', token: other })
    expect((await call(env, trashed, { method: 'DELETE', token: other })).status).toBe(200)
    await leave()
    expect(holders(paper)).toEqual([])
  })
  test.each([
    [
      'a card on a canvas',
      'Board.canvas',
      (url: string) => JSON.stringify({ nodes: [{ id: 'a', type: 'file', file: url }], edges: [] }),
    ],
    ['a cover', 'Covered.md', (url: string) => `---\ncover: ${url}\n---\nWords.\n`],
  ])('a picture it put into somebody else’s space as %s is handed over', async (_, path, body) => {
    const { other, theirs } = await theirSpace()
    const picture = file(3, 15)
    await upload(picture)
    await write(theirs, path, body(urlOf(picture)))
    await leave()
    expect(holders(picture)).toEqual([await idOf(other)])
  })
  test('a picture of its own is not handed to a big space it only reads', async () => {
    const { other, theirs } = await theirSpace('read')
    await write(theirs, 'n0.md', 'hello', other)
    const row = env.db.prepare('select seq, updated_at, hash from notes where space_id = ?').get(theirs) as {
      seq: number
      updated_at: number
      hash: string
    }
    for (let at = 1; at < 260; at++) {
      env.db
        .prepare('insert into notes (id, space_id, path, seq, updated_at, size, hash) values (?, ?, ?, ?, ?, ?, ?)')
        .run(`n${String(at)}`, theirs, `n${String(at)}.md`, row.seq + at, row.updated_at, 5, row.hash)
    }
    const picture = file(3, 9)
    await upload(picture)
    await write(await spaceOf('Mine'), 'diary.md', `![](${urlOf(picture)})`)
    await leave()
    expect(holders(picture)).toEqual([])
    expect(await stored(env, picture.hash)).toBe(404)
  })
  test('a published note stops answering', async () => {
    const space = await spaceOf('Site')
    const { id } = await write(space, 'index.md', '# Hello')
    const published = await call<{ published: { slug: string } }>(env, `/v1/spaces/${space}/publish/${id}`, {
      method: 'PUT',
      token,
      body: {},
    })
    const page = `/p/${published.json.published.slug}`
    expect((await call(env, page)).status).toBe(200)
    await leave()
    expect((await call(env, page)).status).toBe(404)
  })
})
test('an older app that still offers two-factor authentication hears it cannot be turned on', async () => {
  const state = await call<LeavingView>(env, '/v1/second', { token })
  expect(state.json).toEqual({ on: false, since: null, codesLeft: 0, possible: false })
  for (const [path, method] of [
    ['/v1/second', 'POST'],
    ['/v1/second/confirm', 'POST'],
    ['/v1/second', 'DELETE'],
    ['/v1/auth/second', 'POST'],
  ] as const) {
    const refused = await call<LeavingView>(env, path, { method, token, body: {} })
    expect(refused.status, `${method} ${path}`).toBe(410)
    expect(refused.json.error).toBe(NO_SECOND_FACTOR)
  }
})
