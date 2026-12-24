import { mayType } from '@orden/online'
import { subprotocol } from '@orden/rooms'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { askMachine } from '../src/sync-server-machines/src/machines/ask'
import { HOLD_GRACE, HOLD_QUIET, MOST_SOCKETS, PING_EVERY, QUIET_FOR } from '@orden/online/wire'
import { Machine, resumeOf } from '../src/sync-server-machines/src/machines/machine'
import { reachAgain } from '../src/sync-server-machines/src/machines/reach'
import { purgeExpired } from '../src/sync-server-engine/src/trash'
import { type Answer, call, PAST_GUEST_SINCE, signIn, eraseNow, type TestEnv, testEnv } from './harness'
import { doorway, fire, join, machine, type MachineSocket, ordend, type Running, say } from './machine-fakes'

const DEVICE = 'device-laptop'
function refusal(answer: Answer<unknown>): string | null {
  const said = answer.shut?.said[0]
  return said === undefined ? null : (JSON.parse(said) as { error: string }).error
}
const OWNER = 'owner@example.com'
const WRITER = 'writer@example.com'
const READER = 'reader@example.com'
const HETZNER = {
  HETZNER_TOKEN: 'hetzner-token',
  MACHINE_TUNNEL_TOKEN: 'tunnel-token',
  CF_ACCOUNT_ID: 'account',
  CF_ZONE_ID: 'zone',
}
let env: TestEnv
let door: ReturnType<typeof doorway>
const idOf = (email: string) => (env.db.prepare('select id from users where email = ?').get(email) as { id: string }).id
async function session(email: string): Promise<string> {
  const token = await signIn(env, email)
  vi.setSystemTime(Date.now() + 31_000)
  return token
}
function serviceOn() {
  env.db.prepare("update online_service set value = 'on' where key = 'online'").run()
}
function allow(email: string) {
  env.db.prepare('update users set online = 1 where email = ?').run(email)
}
async function world(): Promise<{
  owner: string
  writer: string
  reader: string
  guests: { write: string; read: string }
}> {
  const owner = await session(OWNER)
  const writer = await session(WRITER)
  const reader = await session(READER)
  const ownerId = idOf(OWNER)
  const run = (sql: string, ...values: (string | number)[]) => env.db.prepare(sql).run(...values)
  run(
    `insert into spaces (id, user_id, name, created_at, updated_at, blog_enabled)
     values ('space-1', ?, 'Team', 1, 1, 0)`,
    ownerId,
  )
  run(
    `insert into notes (id, space_id, path, seq, updated_at, size, hash)
     values ('term-1', 'space-1', 'Build.term', 1, 1, 0, 'h'),
            ('copy-1', 'space-1', 'Copy.term', 2, 1, 0, 'h')`,
  )
  run(
    `insert into space_members (space_id, email, item, role, created_at, joined_at)
     values ('space-1', ?, '', 'write', 1, 1), ('space-1', ?, '', 'read', 1, 1)`,
    WRITER,
    READER,
  )
  const guests = { write: 'guest-token-write', read: 'guest-token-read' }
  for (const [role, token] of Object.entries(guests)) {
    run(`insert into guests (id, name, created_at) values (?, 'Guest', 1)`, `guest-${role}`)
    run(
      'insert into guest_sessions (token_hash, guest_id, created_at, expires_at) values (?, ?, 1, 9e15)',
      await sha256(token),
      `guest-${role}`,
    )
    run(
      `insert into guest_members (space_id, guest_id, item, role, joined_at, created_at)
       values ('space-1', ?, '', ?, 1, ?)`,
      `guest-${role}`,
      role,
      PAST_GUEST_SINCE,
    )
  }
  return { owner, writer, reader, guests }
}
interface Term {
  v: number
  machine: string
  session: string
}
const openTerm = (token: string, term?: string, session?: string) =>
  call<Term>(env, '/v2/online/terms', { token, body: { term, session } })
const ownerIn = (running: Running) => join(running, { who: idOf(OWNER), owns: true, role: 'owner' }, 'yes')
const busy = (running: Running) =>
  ordend(running, { t: 'activity', activity: { at: Date.now(), output: 10, cpu: 0, net: 0, homeBytes: 1000 } })
function later(running: Running, ms: number): Promise<boolean> {
  vi.setSystemTime(Date.now() + ms)
  return fire(running)
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const aMinute = (running: Running) => later(running, 60_000)
const tell = (running: Running, what: string, headers: Record<string, string> = {}) =>
  running.machine.fetch(
    new Request(`https://machine.invalid/${what}`, { headers: { 'x-orden-machine': what, ...headers } }),
  )
function withSession(machine: string, columns = '', values = ''): string {
  const user = idOf(OWNER)
  env.db.exec(`insert into machines (id, user_id, created_at${columns}) values ('${machine}', '${user}', 1${values});
    insert into term_sessions (term, machine, session, user_id, created_at)
    values ('term-1', '${machine}', 'session-1', '${user}', 1)`)
  return user
}
const knock = (term: string, token: string) =>
  call(env, `/v2/online/${term}/socket`, {
    headers: {
      upgrade: 'websocket',
      'sec-websocket-protocol': [subprotocol(token), `orden.device.${DEVICE}`].join(', '),
    },
  })
beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
  })
  vi.setSystemTime(Date.UTC(2026, 9, 5, 12))
  door = doorway()
  env = testEnv({ MACHINES: door.MACHINES, ...HETZNER })
})
afterEach(() => {
  vi.useRealTimers()
  env.close()
})
describe('while the service is off', () => {
  test('every route answers 404, as routes that do not exist, and the socket is refused as off for good', async () => {
    const { owner } = await world()
    allow(OWNER)
    expect((await call(env, '/v2/online/machine', { token: owner })).status).toBe(404)
    expect((await call(env, '/v2/online/terms', { token: owner, body: { term: 'term-1' } })).status).toBe(404)
    expect((await call(env, '/v2/online/term-1/socket', { token: owner })).status).toBe(404)
    const knocked = await knock('term-1', owner)
    expect(refusal(knocked)).toBe('off')
    expect(knocked.shut?.code).toBe(4404)
  })
  test('and without the Machine binding the switch alone does not turn it on', async () => {
    env = testEnv()
    const { owner } = await world()
    serviceOn()
    expect((await call(env, '/v2/online/machine', { token: owner })).status).toBe(404)
  })
})
describe('the allow-list and the switches', () => {
  test('Emil is on the list from the migration, by his account id', () => {
    env.db
      .prepare("insert into users (id, email, created_at) values ('78180341-d10b-4bea-92dc-f327035ebfac', 'e@x.ch', 1)")
      .run()
    const admin = env.db.prepare("select value from online_service where key = 'admin'").get() as {
      value: string
    }
    expect(admin.value).toBe('78180341-d10b-4bea-92dc-f327035ebfac')
    const service = env.db.prepare("select value from online_service where key = 'online'").get() as {
      value: string
    }
    expect(service.value).toBe('off')
  })
  test('an account not on the list can make no session and start nothing', async () => {
    const { owner } = await world()
    serviceOn()
    expect((await call(env, '/v2/online/terms', { token: owner, body: { term: 'term-1' } })).json).toEqual({
      error: 'list',
    })
    expect((await call(env, '/v2/online/machine/start', { token: owner, body: {} })).status).toBe(403)
  })
  test('a guest reaches no route, and a reader cannot make a session in the space', async () => {
    const { reader, guests } = await world()
    serviceOn()
    allow(READER)
    expect((await call(env, '/v2/online/machine', { token: guests.write })).status).toBe(403)
    expect((await call(env, '/v2/online/terms', { token: reader, body: { term: 'term-1' } })).json).toEqual({
      error: 'role',
    })
  })
  test('the budget breaker refuses a start past the ceiling', async () => {
    const { owner } = await world()
    serviceOn()
    allow(OWNER)
    env.db
      .prepare("insert into machine_usage (user_id, month, awake_s, mem_gib_s) values ('someone', '2026-10', 1, 1e9)")
      .run()
    const answer = await call(env, '/v2/online/machine/start', { token: owner, body: {} })
    expect(answer.status).toBe(409)
    expect(answer.json).toEqual({ error: 'budget' })
  })
  test('the admin switches are Emil’s alone', async () => {
    const { owner } = await world()
    expect((await call(env, '/v2/online/admin/service', { token: owner, body: { online: true } })).status).toBe(404)
    env.db.prepare("update online_service set value = ? where key = 'admin'").run(idOf(OWNER))
    const on = await call(env, '/v2/online/admin/service', {
      token: owner,
      body: { online: true, ceiling: 12 },
    })
    expect(on.json).toEqual({ online: true, ceiling: 12 })
  })
})
describe('the door', () => {
  async function made() {
    const people = await world()
    serviceOn()
    allow(OWNER)
    const term = await openTerm(people.owner, 'term-1')
    expect(term.status).toBe(200)
    return { ...people, term: term.json }
  }
  test('names the device a socket comes from, its own and nobody else’s', async () => {
    const { owner, writer } = await made()
    const add = (id: string, email: string, name: string) =>
      env.db
        .prepare(
          `insert into devices (id, user_id, name, platform, created_at)
           values (?, ?, ?, 'macos', 1)`,
        )
        .run(id, idOf(email), name)
    add(DEVICE, OWNER, 'Emil’s MacBook')
    door.asked.length = 0
    await knock('term-1', owner)
    const name = door.asked[0]?.headers.get('x-orden-device-name') ?? ''
    expect(decodeURIComponent(name)).toBe('Emil’s MacBook')
    door.asked.length = 0
    await knock('term-1', writer)
    expect(door.asked[0]?.headers.get('x-orden-device-name')).toBe('')
  })
  test('a session is made once per file, on the maker’s own machine', async () => {
    const { owner, term } = await made()
    expect(term.v).toBe(1)
    const again = await call(env, '/v2/online/terms', { token: owner, body: { term: 'term-1' } })
    expect(again.json).toEqual(term)
  })
  test('lets in the three holders as what they are, no guest of the whole space, and nobody may type but the owner', async () => {
    const { owner, writer, reader, guests, term } = await made()
    const seen: Record<string, { role: string; owns: string; guest: string; typing: string }> = {}
    for (const [name, token] of Object.entries({
      owner,
      writer,
      reader,
    })) {
      door.asked.length = 0
      expect((await knock('term-1', token)).status, name).toBe(200)
      const [asked] = door.asked
      expect(asked?.id).toBe(term.machine)
      expect(asked?.headers.get('x-orden-session')).toBe(term.session)
      seen[name] = {
        role: asked?.headers.get('x-orden-role') ?? '',
        owns: asked?.headers.get('x-orden-owns') ?? '',
        guest: asked?.headers.get('x-orden-guest') ?? '',
        typing: asked?.headers.get('x-orden-typing') ?? '',
      }
    }
    door.asked.length = 0
    for (const token of [guests.write, guests.read]) await knock('term-1', token)
    expect(door.asked).toEqual([])
    expect(seen).toEqual({
      owner: { role: 'owner', owns: 'yes', guest: 'no', typing: 'owner' },
      writer: { role: 'write', owns: 'no', guest: 'no', typing: 'owner' },
      reader: { role: 'read', owns: 'no', guest: 'no', typing: 'owner' },
    })
    const types = (typing: 'owner' | 'writers') =>
      Object.fromEntries(
        Object.entries(seen).map(([name, one]) => [
          name,
          mayType(one.role as 'owner' | 'write' | 'read', one.guest === 'yes', one.owns === 'yes', typing),
        ]),
      )
    expect(types('owner')).toEqual({
      owner: true,
      writer: false,
      reader: false,
    })
    expect(types('writers')).toEqual({
      owner: true,
      writer: true,
      reader: false,
    })
  })
  test('only the owner’s socket may wake the machine', async () => {
    const { owner, writer } = await made()
    await knock('term-1', owner)
    expect(door.asked.at(-1)?.headers.get('x-orden-wake')).toBe('yes')
    await knock('term-1', writer)
    expect(door.asked.at(-1)?.headers.get('x-orden-wake')).toBe('no')
  })
  test('with no file id (a device on sync v1), a session of the owner’s alone', async () => {
    const { owner, writer } = await made()
    const alone = await openTerm(owner)
    expect(alone.status).toBe(200)
    expect(alone.json.v).toBe(1)
    door.asked.length = 0
    expect((await knock(alone.json.session, owner)).status).toBe(200)
    expect(door.asked[0]?.headers.get('x-orden-owns')).toBe('yes')
    expect(door.asked[0]?.headers.get('x-orden-session')).toBe(alone.json.session)
    expect(refusal(await knock(alone.json.session, writer))).toBe('gone')
    const stranger = await session('stranger@example.com')
    expect((await openTerm(stranger)).json).toEqual({ error: 'list' })
  })
  test('a copied .term reaches nothing: access is the file’s id, never its text', async () => {
    const { owner } = await made()
    expect(refusal(await knock('copy-1', owner))).toBe('gone')
  })
  test('a trashed file closes to everybody but the machine’s owner', async () => {
    const { owner, writer } = await made()
    env.db.prepare("update notes set deleted = 1 where id = 'term-1'").run()
    expect(refusal(await knock('term-1', writer))).toBe('gone')
    const owned = await knock('term-1', owner)
    expect(owned.status).toBe(200)
    expect(refusal(owned)).toBeNull()
  })
  test('a socket with no session is told to sign in, one with no role that it is gone', async () => {
    await made()
    const nobody = await knock('term-1', 'nobody')
    expect(nobody.status).toBe(101)
    expect(nobody.shut).toEqual({ code: 4401, reason: 'sign in first', said: [] })
    expect(nobody.headers.get('sec-websocket-protocol')).toBe(`orden.device.${DEVICE}`)
    const stranger = await session('stranger@example.com')
    const refused = await knock('term-1', stranger)
    expect(refusal(refused)).toBe('gone')
    expect(refused.headers.get('sec-websocket-protocol')).toBe(`orden.device.${DEVICE}`)
  })
  test('a session ended, or never made, is gone, on a socket the app can read', async () => {
    const { owner } = await made()
    env.db.prepare("update term_sessions set ended_at = 1 where term = 'term-1'").run()
    door.asked.length = 0
    expect(refusal(await knock('term-1', owner))).toBe('gone')
    expect(refusal(await knock('never-1', owner))).toBe('gone')
    expect(door.asked).toEqual([])
  })
  test('typing switched to writers is the owner’s to switch, and the machine is told', async () => {
    const { owner, writer, term } = await made()
    expect(
      (
        await call(env, '/v2/online/terms/term-1', {
          method: 'PATCH',
          token: writer,
          body: { typing: 'writers' },
        })
      ).status,
    ).toBe(404)
    door.asked.length = 0
    await call(env, '/v2/online/terms/term-1', {
      method: 'PATCH',
      token: owner,
      body: { typing: 'writers' },
    })
    expect(door.asked[0]?.headers.get('x-orden-machine')).toBe('typing')
    expect(door.asked[0]?.id).toBe(term.machine)
  })
  const signedOut = () =>
    door.asked.filter((one) => one.headers.get('x-orden-machine') === 'signedout').map((one) => one.id)
  test('lets a socket in with the sign-in it arrived with, for the machine to end it by', async () => {
    const { owner } = await made()
    door.asked.length = 0
    await knock('term-1', owner)
    expect(door.asked[0]?.headers.get('x-orden-login')).toBe(await sha256(owner))
  })
  test('ending every other session tells the machine, the owner’s own sockets included', async () => {
    const { owner: laptop, term } = await made()
    const phone = await session(OWNER)
    await knock('term-1', laptop)
    door.asked.length = 0
    expect((await call(env, '/v1/sessions', { method: 'DELETE', token: phone })).status).toBe(200)
    expect(signedOut()).toEqual([term.machine])
  })
  test('and so does ending one session, signing out, and ending a device', async () => {
    const { writer, term } = await made()
    const phone = await session(OWNER)
    const listed = await call<{ sessions: { id: string; current: boolean }[] }>(env, '/v1/sessions', { token: phone })
    const laptop = listed.json.sessions.find((one) => !one.current)?.id ?? ''
    door.asked.length = 0
    await call(env, `/v1/sessions/${laptop}`, { method: 'DELETE', token: phone })
    expect(signedOut()).toEqual([term.machine])
    door.asked.length = 0
    await call(env, '/v1/auth/signout', { method: 'POST', token: writer })
    expect(signedOut()).toEqual([term.machine])
  })
  test('a guest signing out tells the machine of the terminal it may be watching', async () => {
    const { guests, term } = await made()
    door.asked.length = 0
    await call(env, '/v1/auth/signout', { method: 'POST', token: guests.write })
    expect(signedOut()).toEqual([term.machine])
  })
  test('taking a writer out of the space tells the machine in the same request', async () => {
    const { owner, term } = await made()
    door.asked.length = 0
    const out = await call(env, `/v1/spaces/space-1/share/members/${encodeURIComponent(WRITER)}`, {
      method: 'DELETE',
      token: owner,
    })
    expect(out.status).toBeLessThan(300)
    const revoked = door.asked.find((one) => one.headers.get('x-orden-machine') === 'revoke')
    expect(revoked?.id).toBe(term.machine)
    expect([...(revoked?.headers.keys() ?? [])].sort()).toEqual(['x-orden-id', 'x-orden-machine'])
  })
  test('Settings’ list is every session with what the machine says of it, and those no row names', async () => {
    const { owner, term } = await made()
    door.answers.set('sessions', {
      sessions: [
        { session: term.session, program: 'claude', title: 'Fix the build', alive: true, at: 7 },
        { session: 's_orphan', program: 'sleep', title: null, alive: true, at: null },
      ],
    })
    const listed = await call<{ terms: Record<string, unknown>[] }>(env, '/v2/online/terms', {
      token: owner,
    })
    expect(listed.json.terms).toEqual([
      expect.objectContaining({
        term: 'term-1',
        session: term.session,
        program: 'claude',
        title: 'Fix the build',
        alive: true,
        at: 7,
        trashed: false,
      }),
      expect.objectContaining({ term: null, session: 's_orphan', program: 'sleep', alive: true }),
    ])
    door.answers.set('sessions', { sessions: null })
    const blind = await call<{ terms: Record<string, unknown>[] }>(env, '/v2/online/terms', {
      token: owner,
    })
    expect(blind.json.terms).toEqual([expect.objectContaining({ term: 'term-1', alive: null })])
  })
  test('a session no row names is ended by its own id, on its owner’s machine alone', async () => {
    const { owner, writer, term } = await made()
    door.asked.length = 0
    expect((await call(env, '/v2/online/terms/s_orphan', { method: 'DELETE', token: writer })).status).toBe(404)
    expect((await call(env, '/v2/online/terms/not-a-session', { method: 'DELETE', token: owner })).status).toBe(404)
    expect(door.asked).toEqual([])
    const ended = await call(env, '/v2/online/terms/s_orphan', { method: 'DELETE', token: owner })
    expect(ended.status).toBe(200)
    expect(door.asked.at(-1)?.id).toBe(term.machine)
    expect(door.asked.at(-1)?.headers.get('x-orden-machine')).toBe('end')
    expect(door.asked.at(-1)?.headers.get('x-orden-session')).toBe('s_orphan')
  })
  test('a file moved to another space keeps its session, and a copy beside it gets its own', async () => {
    const { owner, term } = await made()
    const ask = (id: string) => openTerm(owner, id, term.session)
    expect((await ask('copy-1')).json.session).not.toBe(term.session)
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, updated_at, size, hash)
         values ('moved-1', 'space-1', 'Elsewhere/Build.term', 3, 1, 0, 'h')`,
      )
      .run()
    env.db.prepare(`update notes set deleted = 1 where id = 'term-1'`).run()
    expect((await ask('moved-1')).json).toEqual(term)
    expect(env.db.prepare('select term from term_sessions where session = ?').get(term.session)).toEqual({
      term: 'moved-1',
    })
  })
  test('a ninth session is refused with the list of the eight, also when the eighth is made meanwhile', async () => {
    const { owner, term } = await made()
    for (let at = 2; at <= 9; at++) {
      env.db
        .prepare(
          `insert into notes (id, space_id, path, seq, updated_at, size, hash)
           values (?, 'space-1', ?, ?, 1, 0, 'h')`,
        )
        .run(`term-${String(at)}`, `T${String(at)}.term`, at + 10)
    }
    for (let at = 2; at <= 7; at++) {
      expect((await openTerm(owner, `term-${String(at)}`)).status).toBe(200)
    }
    env.justBefore(/insert into term_sessions/, () => {
      env.db
        .prepare('insert into term_sessions (term, machine, session, user_id, created_at) values (?, ?, ?, ?, 2)')
        .run('term-8', term.machine, 'session-8', idOf(OWNER))
    })
    for (let tries = 0; tries < 2; tries++) {
      const ninth = await openTerm(owner, 'term-9')
      expect(ninth.status).toBe(409)
      expect(ninth.json).toEqual({ error: 'sessions', sessions: expect.any(Array) })
      expect((ninth.json as unknown as { sessions: string[] }).sessions).toHaveLength(8)
    }
  })
})
describe('a session made on sync v1, asked for by its file under v2', () => {
  const live = () => env.db.prepare('select term, session from term_sessions where ended_at is null').all()
  const keyOf = (session: string) =>
    (
      env.db.prepare('select term from term_sessions where session = ?').get(session) as {
        term: string
      }
    ).term
  async function v1() {
    const people = await world()
    serviceOn()
    allow(OWNER)
    const made = await openTerm(people.owner)
    expect(made.status).toBe(200)
    return { ...people, v1: made.json }
  }
  test('is the same session, now the file’s, and the count stays', async () => {
    const { owner, writer, v1: old } = await v1()
    const asked = await openTerm(owner, 'term-1', old.session)
    expect(asked.json).toEqual(old)
    expect(live()).toEqual([{ term: 'term-1', session: old.session }])
    expect((await openTerm(owner, 'term-1')).json).toEqual(old)
    expect((await openTerm(owner, 'term-1', old.session)).json).toEqual(old)
    expect(live()).toHaveLength(1)
    door.asked.length = 0
    expect((await knock('term-1', writer)).status).toBe(200)
    expect(door.asked[0]?.headers.get('x-orden-session')).toBe(old.session)
    expect(door.asked[0]?.headers.get('x-orden-role')).toBe('write')
    expect(refusal(await knock(old.session, writer))).toBe('gone')
  })
  test('a socket still named by the session goes on: a device not yet on v2, or back on v1', async () => {
    const { owner, v1: old } = await v1()
    await openTerm(owner, 'term-1', old.session)
    door.asked.length = 0
    const knocked = await knock(old.session, owner)
    expect(refusal(knocked)).toBeNull()
    expect(door.asked[0]?.headers.get('x-orden-session')).toBe(old.session)
    expect(door.asked[0]?.headers.get('x-orden-owns')).toBe('yes')
    const again = await reachAgain(env, old.machine, [{ who: idOf(OWNER), term: old.session, guest: false }])
    expect(again.map((one) => one.session)).toEqual([old.session])
  })
  test('is adopted once: another file naming it gets a session of its own', async () => {
    const { owner, v1: old } = await v1()
    await openTerm(owner, 'term-1', old.session)
    const copy = await openTerm(owner, 'copy-1', old.session)
    expect(copy.status).toBe(200)
    expect(copy.json.session).not.toBe(old.session)
    expect(keyOf(old.session)).toBe('term-1')
  })
  test('is never somebody else’s to adopt, nor taken over by opening the file first', async () => {
    const { owner, writer, v1: old } = await v1()
    allow(WRITER)
    const theirs = await openTerm(writer, 'term-1', old.session)
    expect(theirs.status).toBe(409)
    expect(theirs.json).toEqual({ error: 'gone' })
    expect(keyOf(old.session)).toBe(old.session)
    expect(live()).toHaveLength(1)
    const mine = await openTerm(owner, 'term-1', old.session)
    expect(mine.json).toEqual(old)
    expect(keyOf(old.session)).toBe('term-1')
  })
  test('nor a moved file’s, whose words name the owner’s session', async () => {
    const { owner, writer } = await world()
    serviceOn()
    allow(OWNER)
    allow(WRITER)
    const made = await openTerm(owner, 'term-1')
    env.db
      .prepare(
        `insert into notes (id, space_id, path, seq, updated_at, size, hash)
         values ('moved-1', 'space-1', 'Elsewhere/Build.term', 3, 1, 0, 'h')`,
      )
      .run()
    env.db.prepare(`update notes set deleted = 1 where id = 'term-1'`).run()
    const theirs = await openTerm(writer, 'moved-1', made.json.session)
    expect(theirs.status).toBe(409)
    const mine = await openTerm(owner, 'moved-1', made.json.session)
    expect(mine.json).toEqual(made.json)
  })
  test('a copy of somebody’s file, theirs still there, is a session of the copier’s own', async () => {
    const { owner, writer } = await world()
    serviceOn()
    allow(OWNER)
    allow(WRITER)
    const made = await openTerm(owner, 'term-1')
    const copy = await openTerm(writer, 'copy-1', made.json.session)
    expect(copy.status).toBe(200)
    expect(copy.json.session).not.toBe(made.json.session)
    expect(keyOf(made.json.session)).toBe('term-1')
  })
  test('one ended, or never made, is a new session as before', async () => {
    const { owner, v1: old } = await v1()
    env.db.prepare('update term_sessions set ended_at = 1 where session = ?').run(old.session)
    const fresh = await openTerm(owner, 'term-1', old.session)
    expect(fresh.status).toBe(200)
    expect(fresh.json.session).not.toBe(old.session)
    const unknown = await openTerm(owner, 'copy-1', 's_nobody')
    expect(unknown.status).toBe(200)
    expect(live()).toHaveLength(2)
  })
  test('never over a session the file already has', async () => {
    const { owner, v1: old } = await v1()
    const had = await openTerm(owner, 'term-1')
    const asked = await openTerm(owner, 'term-1', old.session)
    expect(asked.json).toEqual(had.json)
    expect(keyOf(old.session)).toBe(old.session)
  })
})
describe('emptying the trash of a .term file', () => {
  const endedAt = (term: string) =>
    (
      env.db.prepare('select ended_at from term_sessions where term = ?').get(term) as {
        ended_at: number | null
      }
    ).ended_at
  const ends = () =>
    door.asked
      .filter((one) => one.headers.get('x-orden-machine') === 'end')
      .map((one) => ({ machine: one.id, session: one.headers.get('x-orden-session') }))
  async function two() {
    const people = await world()
    serviceOn()
    allow(OWNER)
    allow(WRITER)
    const mine = await openTerm(people.owner, 'term-1')
    const theirs = await openTerm(people.writer, 'copy-1')
    expect([mine.status, theirs.status]).toEqual([200, 200])
    env.db.prepare('update notes set deleted = 1, deleted_at = ? where space_id = ?').run(Date.now(), 'space-1')
    door.asked.length = 0
    return { ...people, mine: mine.json, theirs: theirs.json }
  }
  test('one note at a time: its session ends, on the machine, and frees its place', async () => {
    const { owner, mine, theirs } = await two()
    expect(endedAt('term-1')).toBeNull()
    const purged = await call(env, '/v1/trash/notes/term-1', { token: owner, method: 'DELETE' })
    expect(purged.status).toBe(200)
    expect(endedAt('term-1')).not.toBeNull()
    expect(endedAt('copy-1')).toBeNull()
    expect(ends()).toEqual([{ machine: mine.machine, session: mine.session }])
    await call(env, '/v1/trash', { token: owner, method: 'DELETE' })
    expect(endedAt('copy-1')).not.toBeNull()
    expect(ends().at(-1)).toEqual({ machine: theirs.machine, session: theirs.session })
  })
  test('a whole space: every session of its files, whoever’s machine it is on', async () => {
    const { owner, mine, theirs } = await two()
    env.db.prepare("update spaces set deleted = 1, deleted_at = ? where id = 'space-1'").run(Date.now())
    expect((await call(env, '/v1/trash/spaces/space-1', { token: owner, method: 'DELETE' })).status).toBe(200)
    expect([endedAt('term-1'), endedAt('copy-1')]).not.toContain(null)
    expect(ends()).toEqual(
      expect.arrayContaining([
        { machine: mine.machine, session: mine.session },
        { machine: theirs.machine, session: theirs.session },
      ]),
    )
  })
  test('the nightly job, once the file has waited its 14 days', async () => {
    const { mine } = await two()
    await purgeExpired(env, Date.now())
    expect(endedAt('term-1')).toBeNull()
    await purgeExpired(env, Date.now() + 15 * 24 * 60 * 60 * 1000)
    expect(endedAt('term-1')).not.toBeNull()
    expect(ends()).toContainEqual({ machine: mine.machine, session: mine.session })
  })
  test('the account that owned the space: a writer’s session in it ends too', async () => {
    const { theirs } = await two()
    await eraseNow(env, { id: idOf(OWNER), email: OWNER })
    expect(endedAt('copy-1')).not.toBeNull()
    expect(ends()).toContainEqual({ machine: theirs.machine, session: theirs.session })
  })
  test('only deleting it leaves the session running, as before', async () => {
    const { owner } = await two()
    expect((await call(env, '/v1/trash', { token: owner })).status).toBe(200)
    expect([endedAt('term-1'), endedAt('copy-1')]).toEqual([null, null])
    expect(ends()).toEqual([])
  })
})
describe('a note made under a session’s own id', () => {
  async function stranded() {
    const people = await world()
    serviceOn()
    allow(OWNER)
    const made = await openTerm(people.owner)
    expect(made.status).toBe(200)
    const stranger = await session('stranger@example.com')
    const theirs = (
      await call<{ space: { id: string } }>(env, '/v1/spaces', {
        token: stranger,
        body: { name: 'Mine' },
      })
    ).json.space.id
    await call(env, `/v2/spaces/${theirs}/prepare`, { token: stranger, method: 'POST' })
    await call(env, `/v2/spaces/${theirs}/ops`, {
      token: stranger,
      body: {
        ops: [
          {
            op: 'o1',
            t: 'create',
            id: made.json.session,
            kind: 'note',
            parent: null,
            name: 'x.term',
            seen: 0,
          },
        ],
      },
    })
    return { ...people, stranger, theirs, id: made.json.session }
  }
  test('lets nobody but the session’s own account through the door', async () => {
    const { stranger, id } = await stranded()
    expect(refusal(await knock(id, stranger))).toBe('gone')
  })
  test('keeps nobody from adopting the session by the file that names it', async () => {
    const { owner, id } = await stranded()
    const adopted = await openTerm(owner, 'term-1', id)
    expect(adopted.json.session).toBe(id)
    expect(env.db.prepare('select count(*) as many from term_sessions where ended_at is null').get()).toEqual({
      many: 1,
    })
  })
  test('ends nobody’s session when it is emptied out of the trash', async () => {
    const { stranger, theirs, id } = await stranded()
    await call(env, `/v2/spaces/${theirs}/ops`, {
      token: stranger,
      body: { ops: [{ op: 'o2', t: 'delete', id, seen: 1 }] },
    })
    await call(env, `/v1/trash/notes/${id}`, { token: stranger, method: 'DELETE' })
    expect(env.db.prepare('select ended_at from term_sessions where session = ?').get(id)).toEqual({
      ended_at: null,
    })
  })
})
describe('a machine', () => {
  const ID = 'm_test'
  let user: string
  beforeEach(async () => {
    await world()
    serviceOn()
    allow(OWNER)
    user = withSession(ID)
  })
  const machineRow = () => env.db.prepare('select * from machines where id = ?').get(ID) as Record<string, unknown>
  test('wakes for its owner’s socket, links ordend and opens the session', async () => {
    const running = await machine(env, ID, user)
    const socket = await ownerIn(running)
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.calls).toEqual(['start machine', 'link'])
    expect(socket.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
    expect(machineRow().state).toBe('awake')
    await say(running, socket, { t: 'hello', cols: 120, rows: 40 })
    expect(running.host.link_?.take()).toEqual([
      { t: 'open', session: 'session-1', cols: 80, rows: 24 },
      { t: 'want', session: 'session-1', since: 0 },
      { t: 'size', session: 'session-1', cols: 120, rows: 40 },
      { t: 'want', session: 'session-1', since: 0 },
    ])
  })
  test('a start the host refuses tells the socket, which may ask again', async () => {
    const running = await machine(env, ID, user)
    running.host.failStart = true
    const socket = await ownerIn(running)
    expect(await running.machine.state()).toBe('asleep')
    expect(socket.of('machine').slice(-2)).toEqual([
      { t: 'machine', state: 'starting' },
      { t: 'machine', state: 'asleep', reason: 'restart' },
    ])
    const again = await ownerIn(running)
    expect(await running.machine.state()).toBe('awake')
    expect(again.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
  })
  test('does not wake for a watcher, nor for an owner the gate refuses', async () => {
    const running = await machine(env, ID, user)
    await join(running, { who: 'someone' })
    expect(await running.machine.state()).toBe('asleep')
    const owner = await join(running, { who: user, owns: true, role: 'owner' }, 'budget')
    expect(await running.machine.state()).toBe('asleep')
    expect(owner.of('refused')).toEqual([{ t: 'refused', error: 'budget' }])
  })
  test('fans output out, each socket from where it is, and a late joiner gets a screen', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    const bytes = (text: string) => new TextEncoder().encode(text)
    await ordend(running, { t: 'out', session: 'session-1', seq: 0, data: bytes('hello') })
    await ordend(running, { t: 'out', session: 'session-1', seq: 5, data: bytes(' world') })
    expect(owner.bytes).toHaveLength(2)
    const reader = await join(running, { who: 'reader' })
    await say(running, reader, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, {
      t: 'screen',
      session: 'session-1',
      seq: 11,
      cols: 80,
      rows: 24,
      data: 'hello world',
    })
    await ordend(running, { t: 'out', session: 'session-1', seq: 11, data: bytes('!') })
    expect(reader.of('screen')).toEqual([{ t: 'screen', seq: 11, cols: 80, rows: 24, data: 'hello world' }])
    expect(reader.bytes).toHaveLength(1)
    expect(owner.bytes).toHaveLength(3)
    expect(owner.of('screen')).toEqual([{ t: 'screen', seq: 0, cols: 80, rows: 24, data: '' }])
  })
  test('a watcher arriving on an ended session does not start it again', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'ended', session: 'session-1', code: 0 })
    running.host.link_?.take()
    const reader = await join(running, { who: idOf(READER), role: 'read' })
    await say(running, reader, { t: 'hello', cols: 80, rows: 24 })
    const guest = await join(running, { who: 'guest', role: 'read', guest: true })
    await say(running, guest, { t: 'hello', cols: 80, rows: 24 })
    await say(running, guest, { t: 'start' })
    expect(guest.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    expect((running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open')).toEqual([])
    expect(reader.of('ended')).toEqual([{ t: 'ended', code: 0 }])
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    expect((running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open')).toEqual([])
    await say(running, await ownerIn(running), { t: 'hello', cols: 80, rows: 24 })
    expect((running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open')).toEqual([
      { t: 'open', session: 'session-1', cols: 80, rows: 24 },
    ])
  })
  test('a watcher’s open says it only watches, and its owner’s still goes after it', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'ended', session: 'session-1', code: 0 })
    running.host.link_?.take()
    running.state.drop(owner as never)
    const again = { ...running, machine: new Machine(running.state as never, env, running.host) }
    const opens = () => (running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open')
    const reader = await join(again, { who: 'reader', role: 'read' })
    await say(again, reader, { t: 'hello', cols: 80, rows: 24 })
    await vi.waitFor(() => {
      expect(opens()).toEqual([{ t: 'open', session: 'session-1', cols: 80, rows: 24, watching: true }])
    })
    const back = await join(again, { who: user, owns: true, role: 'owner' })
    await say(again, back, { t: 'hello', cols: 80, rows: 24 })
    expect(opens()).toEqual([{ t: 'open', session: 'session-1', cols: 80, rows: 24 }])
  })
  test('watchers cannot take every socket on a terminal from its owner', async () => {
    const running = await machine(env, ID, user)
    const fill = async (who: string, role: 'read' | 'write', typing: 'owner' | 'writers') => {
      let joined = 0
      for (let at = 0; at <= MOST_SOCKETS; at += 1) {
        const one = await join(running, { who: `${who}-${String(at)}`, role, typing })
        if (one.of('refused').length) return joined
        joined += 1
      }
      return joined
    }
    const readers = await fill('reader', 'read', 'owner')
    expect(await fill('reader-again', 'read', 'owner')).toBe(0)
    expect(readers).toBeLessThan(MOST_SOCKETS)
    expect(running.state.getWebSockets('session-1')).toHaveLength(readers)
    const writers = await fill('writer', 'write', 'writers')
    expect(writers).toBeGreaterThan(0)
    expect(readers + writers).toBeLessThan(MOST_SOCKETS)
    let owners = 0
    for (; owners <= MOST_SOCKETS; owners += 1) {
      const owner = await ownerIn(running)
      if (owner.of('refused').length) break
    }
    expect(owners).toBeGreaterThan(0)
    expect(readers + writers + owners).toBe(MOST_SOCKETS)
  })
  test('a key and its echo pass through with no storage, no query and no wait', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const watcher = await join(running, { who: 'reader', role: 'read' })
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await say(running, watcher, { t: 'hello', cols: 80, rows: 24 })
    running.host.link_?.take()
    const storage = running.state.storage
    const touched = (['get', 'put', 'delete', 'list', 'setAlarm', 'deleteAll'] as const).map((name) =>
      vi.spyOn(storage, name),
    )
    const queried = vi.spyOn(env.DB, 'prepare')
    const socket = owner as unknown as WebSocket
    void running.machine.webSocketMessage(socket, JSON.stringify({ t: 'in', data: 'a' }))
    void running.machine.webSocketMessage(socket, new TextEncoder().encode('b').buffer as ArrayBuffer)
    const keys = (running.host.link_?.take() ?? []).filter((frame) => frame.t === 'in')
    expect(keys).toEqual([
      { t: 'in', session: 'session-1', data: new TextEncoder().encode('a') },
      { t: 'in', session: 'session-1', data: new TextEncoder().encode('b') },
    ])
    void running.machine.fromOrdend({
      t: 'out',
      session: 'session-1',
      seq: 0,
      data: new TextEncoder().encode('ab'),
    })
    expect(owner.bytes).toHaveLength(1)
    expect(watcher.bytes).toHaveLength(1)
    for (const spy of [...touched, queried]) expect(spy).not.toHaveBeenCalled()
    expect(owner.of('typed')).toEqual([])
    expect(watcher.of('typed')).toHaveLength(2)
  })
  test('refuses a reader’s keys and sends nothing of them down', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const reader = await join(running, { who: 'reader', role: 'read' })
    running.host.link_?.take()
    await say(running, reader, { t: 'in', data: 'rm -rf ~\r' })
    expect(reader.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    expect(running.host.link_?.take()).toEqual([])
  })
  test('a writer types once typing is writers, and the pty takes the typist’s size', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const writer = await join(running, { who: idOf(WRITER), role: 'write', cols: 60, rows: 20 })
    expect(writer.of('role').at(-1)).toEqual({ t: 'role', type: false, keys: true })
    await tell(running, 'typing', { 'x-orden-term': 'term-1', 'x-orden-typing': 'writers' })
    expect(writer.of('role').at(-1)).toEqual({ t: 'role', type: true, keys: true })
    running.host.link_?.take()
    await say(running, writer, { t: 'in', data: 'ls\r' })
    const sent = running.host.link_?.take() ?? []
    expect(sent.find((one) => one.t === 'size')).toEqual({
      t: 'size',
      session: 'session-1',
      cols: 60,
      rows: 20,
    })
    expect(sent.find((one) => one.t === 'in')).toMatchObject({ t: 'in', session: 'session-1' })
    expect(writer.of('size').at(-1)).toEqual({ t: 'size', cols: 60, rows: 20, by: idOf(WRITER) })
  })
  test('a sign-in that ended closes its sockets at once, the owner’s too', async () => {
    const running = await machine(env, ID, user)
    const login = await sha256(await session(OWNER))
    const laptop = await join(running, { who: user, owns: true, role: 'owner', login: 'ended' }, 'yes')
    const phone = await join(running, { who: user, owns: true, role: 'owner', login }, 'yes')
    await tell(running, 'signedout')
    expect(laptop.closedWith?.code).toBe(4401)
    expect(phone.closedWith).toBeNull()
  })
  test('a machine lets in and wakes for who may be there at that moment', async () => {
    const running = await machine(env, ID, user)
    const token = await session(OWNER)
    const login = await sha256(token)
    const waiting = await join(running, { who: user, owns: true, role: 'owner', login })
    const reader = await join(running, { who: idOf(READER), role: 'read' })
    env.db.prepare('delete from sessions where token_hash = ?').run(login)
    env.db.prepare('delete from space_members where email = ?').run(READER)
    await say(running, waiting, { t: 'hello', cols: 80, rows: 24 })
    const late = await join(running, { who: idOf(READER), role: 'read' })
    const again = await join(running, { who: user, owns: true, role: 'owner', login }, 'yes')
    expect([waiting, reader, late, again].map((one) => one.closedWith?.code)).toEqual([4401, 4403, 4403, 4401])
    env.justBefore(/^with pairs/, () => {
      throw new Error('the database is away')
    })
    const unsure = await join(running, { who: idOf(WRITER), role: 'write' })
    expect(unsure.closedWith?.code).toBe(1012)
    expect([late, again, unsure].flatMap((one) => [...one.of('role'), ...one.of('machine')])).toEqual([])
    expect(await running.machine.state()).toBe('asleep')
    expect(running.host.calls).toEqual([])
  })
  test('a start closes whoever may no longer be there before the machine is up', async () => {
    const running = await machine(env, ID, user)
    const reader = await join(running, { who: idOf(READER), role: 'read' })
    env.db.prepare('delete from space_members where email = ?').run(READER)
    const start = running.host.start.bind(running.host)
    running.host.start = async (...given) => {
      expect(reader.closedWith?.code).toBe(4403)
      await start(...given)
    }
    await running.machine.wake()
    expect(await running.machine.state()).toBe('awake')
  })
  test('and the minute closes a socket whose sign-in has ended, even when nobody said', async () => {
    const laptopToken = await session(OWNER)
    const phoneToken = await session(OWNER)
    const running = await machine(env, ID, user)
    const laptop = await join(
      running,
      { who: user, owns: true, role: 'owner', login: await sha256(laptopToken) },
      'yes',
    )
    const phone = await join(running, { who: user, owns: true, role: 'owner', login: await sha256(phoneToken) }, 'yes')
    env.db.prepare('delete from sessions where token_hash = ?').run(await sha256(laptopToken))
    await busy(running)
    expect(await aMinute(running)).toBe(true)
    expect(laptop.closedWith?.code).toBe(4401)
    expect(phone.closedWith).toBeNull()
  })
  test.each(['revoke', 'signedout'])(
    'a machine told %s that cannot ask sends everybody back to the door',
    async (told) => {
      const running = await machine(env, ID, user)
      const owner = await join(running, {
        who: user,
        owns: true,
        role: 'owner',
        login: await sha256(await session(OWNER)),
      })
      const reader = await join(running, { who: idOf(READER), role: 'read' })
      env.justBefore(/sessions/, () => {
        throw new Error('the database is away')
      })
      expect((await tell(running, told)).status).toBe(204)
      expect([owner, reader].map((one) => one.closedWith?.code)).toEqual([1012, 1012])
    },
  )
  test('revocation closes a socket at once, and a guest of the whole space never stays', async () => {
    const running = await machine(env, ID, user)
    const writer = await join(running, { who: idOf(WRITER), role: 'write', typing: 'writers' })
    const guest = await join(running, {
      who: 'guest-write',
      guest: true,
      role: 'write',
      typing: 'writers',
    })
    env.db.prepare('delete from space_members where email = ?').run(WRITER)
    await tell(running, 'revoke')
    expect(writer.closedWith?.code).toBe(4403)
    env.db.prepare("update guest_members set role = 'read' where guest_id = 'guest-write'").run()
    await tell(running, 'revoke')
    expect(guest.closedWith?.code).toBe(4403)
  })
  test('a space that ended closes everybody’s socket but the owner’s', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const writer = await join(running, { who: idOf(WRITER), role: 'write', typing: 'writers' })
    const reader = await join(running, { who: idOf(READER), role: 'read' })
    env.db.prepare("update spaces set deleted = 1 where id = 'space-1'").run()
    await tell(running, 'revoke')
    expect([writer, reader].map((one) => one.closedWith?.code)).toEqual([4403, 4403])
    expect(owner.closedWith).toBeNull()
  })
  test('revocation leaves a socket the person still reaches the terminal by', async () => {
    const running = await machine(env, ID, user)
    env.db.prepare("update term_sessions set typing = 'writers'").run()
    const writer = await join(running, { who: idOf(WRITER), role: 'write', typing: 'writers' })
    env.db
      .prepare(
        `insert into space_members (space_id, email, item, role, created_at, joined_at)
         values ('space-1', ?, 'term-1', 'read', 1, 1)`,
      )
      .run(WRITER)
    await tell(running, 'revoke')
    expect(writer.of('role').at(-1)).toEqual({ t: 'role', type: true, keys: true })
    env.db.prepare("delete from space_members where email = ? and item = 'term-1'").run(WRITER)
    env.justBefore(/^with pairs/, () => void say(running, writer, { t: 'size', cols: 120, rows: 40 }))
    await tell(running, 'revoke')
    expect(writer.closedWith).toBeNull()
    expect(writer.of('role').at(-1)).toEqual({ t: 'role', type: true, keys: true })
    expect(writer.deserializeAttachment()).toMatchObject({ cols: 120, rows: 40 })
  })
  test('the minute closes what the rows no longer let in, even when nobody said', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const reader = await join(running, { who: idOf(READER), role: 'read' })
    env.db.prepare('delete from space_members where email = ?').run(READER)
    await busy(running)
    expect(await aMinute(running)).toBe(true)
    expect(reader.closedWith?.code).toBe(4403)
    expect(owner.closedWith).toBeNull()
  })
  test('sleeps 15 idle minutes after the last sign of use, saving as it goes', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await ordend(running, {
      t: 'activity',
      activity: { at: Date.now(), output: 10, cpu: 0.5, net: 0, homeBytes: 4096 },
    })
    for (let minute = 1; minute <= 15; minute++) {
      await aMinute(running)
      expect(await running.machine.state(), `minute ${String(minute)}`).toBe('awake')
    }
    await aMinute(running)
    expect(await running.machine.state()).toBe('asleep')
    expect(owner.of('machine').at(-1)).toEqual({ t: 'machine', state: 'asleep', reason: 'idle' })
    expect(running.host.calls).toEqual(['start machine', 'link', 'snapshot', 'backup /home/nib', 'stop'])
    const row = machineRow()
    expect(row.snapshot).toBe('snap-1')
    expect(row.backup_key).toBe('backup-1.tar.zst')
    expect(row.home_bytes).toBe(4096)
    const usage = env.db.prepare('select * from machine_usage where user_id = ?').get(user) as {
      awake_s: number
      cpu_s: number
    }
    expect(usage.awake_s).toBe(16 * 60)
    expect(usage.cpu_s).toBeGreaterThan(0)
    const kinds = (
      env.db.prepare('select kind from machine_events where machine = ? order by id').all(ID) as {
        kind: string
      }[]
    ).map((one) => one.kind)
    expect(kinds).toEqual(expect.arrayContaining(['open', 'wake', 'backup', 'snapshot', 'sleep']))
  })
  test('every second awake is counted once, when a stop meets the minute and when the database is away', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const used = () => env.db.prepare('select awake_s, cpu_s from machine_usage where user_id = ?').get(user)
    const working = () =>
      ordend(running, {
        t: 'activity',
        activity: { at: Date.now(), output: 10, cpu: 0.5, net: 0, homeBytes: 4096 },
      })
    await working()
    await aMinute(running)
    const one = used() as { awake_s: number; cpu_s: number }
    expect(one).toEqual({ awake_s: 60, cpu_s: expect.any(Number) })
    await working()
    env.justBefore(/insert into machine_usage/, () => {
      throw new Error('the database is away')
    })
    await aMinute(running)
    expect(used()).toEqual(one)
    await aMinute(running)
    expect(used()).toEqual({ awake_s: 180, cpu_s: 2 * one.cpu_s })
    const stopped: Promise<void>[] = []
    const usage = running.host.usage.bind(running.host)
    running.host.usage = async () => {
      running.host.usage = usage
      stopped.push(running.machine.sleep('stopped'))
      for (let people = 0; people < 20; people++) await join(running, { who: idOf(READER), role: 'read' })
      return await usage()
    }
    await aMinute(running)
    await Promise.all(stopped)
    expect(await running.machine.state()).toBe('asleep')
    expect(used()).toEqual({ awake_s: 240, cpu_s: 2 * one.cpu_s })
  })
  test('wakes from its snapshot when it is good, and from the backup when it is not', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    await running.machine.sleep('stopped')
    running.host.calls.length = 0
    await running.machine.wake()
    expect(running.host.calls).toEqual(['restore snapshot snap-1', 'start machine', 'link'])
    await running.machine.sleep('stopped')
    running.host.calls.length = 0
    env.db.prepare('update machines set snapshot_at = ? where id = ?').run(Date.now() - 31 * 24 * 3600_000, ID)
    await running.machine.wake()
    expect(running.host.calls[0]).toBe('start machine')
    expect(running.host.calls[1]).toMatch(/^restore backup .*backup-1/)
  })
  test('a start and a stop asked for at once end as the later one says, on the host too', async () => {
    const running = await machine(env, ID, user)
    const { host } = running
    const during = (at: 'start' | 'stop', other: () => Promise<void>) =>
      new Promise<void>((done, failed) => {
        const run = host[at].bind(host) as (...given: unknown[]) => Promise<void>
        host[at] = async (...given: unknown[]) => {
          host[at] = run
          other().then(done, failed)
          for (let people = 0; people < 5; people++) await join(running, { who: idOf(READER), role: 'read' })
          await run(...given)
        }
      })
    const sleeping = during('start', () => running.machine.sleep('stopped'))
    await running.machine.wake()
    await sleeping
    expect([await running.machine.state(), host.up, host.link_?.closed]).toEqual(['asleep', false, true])
    await running.machine.wake()
    const waking = during('stop', () => running.machine.wake())
    await running.machine.sleep('stopped')
    await waking
    expect([await running.machine.state(), host.up, host.link_?.closed]).toEqual(['awake', true, false])
  })
  const events = () =>
    env.db.prepare('select kind, detail from machine_events where machine = ? order by id').all(ID) as {
      kind: string
      detail: string | null
    }[]
  test('a link that goes quiet is made again, its sockets told it dropped and came back', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await pass(QUIET_FOR * 2)
    expect(running.host.calls).toEqual(['start machine', 'link'])
    const frozen = running.host.link_
    if (frozen) frozen.silent = true
    await pass(25_000)
    expect(frozen?.closed).toBe(true)
    expect(running.host.calls).toEqual(['start machine', 'link', 'link'])
    expect(owner.of('link')).toEqual([
      { t: 'link', up: false },
      { t: 'link', up: true },
    ])
    const states = owner.of('machine').map((one) => one.state)
    expect(states.slice(states.indexOf('awake') + 1)).toEqual([])
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.link_?.take()).toEqual(
      expect.arrayContaining([
        { t: 'open', session: 'session-1', cols: 80, rows: 24 },
        { t: 'want', session: 'session-1', since: 0 },
      ]),
    )
    expect(events().map((one) => one.kind)).toContain('relink')
  })
  test('a stop the database cut short is over by the next minute, though another change was under way then', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const away = () => {
      throw new Error('the database is away')
    }
    env.justBefore(/set slept_at/, away)
    await expect(running.machine.sleep('stopped')).rejects.toThrow('away')
    const sleeping = running.machine.sleep('stopped').catch(() => undefined)
    env.justBefore(/set slept_at/, away)
    await Promise.all([sleeping, aMinute(running)])
    expect(running.state.kept.get('state')).toBe('asleep')
    expect(env.db.prepare('select state from machines where id = ?').get(ID)).toEqual({ state: 'asleep' })
  })
  test('a link lost while the one before is still being made again is made again at once too', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const links = () => running.host.calls.filter((one) => one === 'link').length
    env.justBefore(/insert into machine_events/, () => running.host.link_?.close())
    running.host.link_?.close()
    await vi.waitFor(() => {
      expect(links()).toBe(3)
    })
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.link_?.closed).toBe(false)
  })
  test('a link that cannot be made again restarts the machine from a snapshot taken first', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    if (running.host.link_) running.host.link_.silent = true
    running.host.failLinks = 1
    await pass(QUIET_FOR + PING_EVERY)
    expect(running.host.calls).toEqual([
      'start machine',
      'link',
      'link',
      'snapshot',
      'stop',
      'restore snapshot snap-1',
      'start machine',
      'link',
    ])
    expect(await running.machine.state()).toBe('awake')
    const states = owner.of('machine').map((one) => one.state)
    expect(states.slice(states.indexOf('awake') + 1)).toEqual(['starting', 'starting', 'awake'])
    expect(owner.of('link')).toEqual([{ t: 'link', up: false }])
    expect(events()).toEqual(
      expect.arrayContaining([
        { kind: 'failed', detail: 'link: Error ordend answered 401' },
        { kind: 'sleep', detail: 'restart' },
        { kind: 'wake', detail: 'snapshot' },
      ]),
    )
  })
  test('a failure whose audit cannot be written is logged, and the restart goes on', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    if (running.host.link_) running.host.link_.silent = true
    running.host.failLinks = 1
    env.justBefore(/insert into machine_events/, () => {
      throw new Error('database is not open')
    })
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      await pass(QUIET_FOR + PING_EVERY)
      expect(running.host.calls.slice(-3)).toEqual(['restore snapshot snap-1', 'start machine', 'link'])
      expect(await running.machine.state()).toBe('awake')
      expect(logged.mock.calls.map(([line]) => String(line))).toEqual(
        expect.arrayContaining([expect.stringContaining(`"failed":"machine ${ID} audit"`)]),
      )
    } finally {
      logged.mockRestore()
    }
    expect(events()).not.toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'failed' })]))
  })
  test('a terminal opened while the link is gone makes it again at once', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const again = { ...running, machine: new Machine(running.state as never, env, running.host) }
    const owner = await join(again, { who: user, owns: true, role: 'owner' })
    await say(again, owner, { t: 'hello', cols: 80, rows: 24 })
    await vi.waitFor(() => {
      expect(owner.of('link').at(-1)).toEqual({ t: 'link', up: true })
    })
    expect(running.host.calls).toEqual(['start machine', 'link', 'link'])
    expect(owner.of('machine')).toEqual([{ t: 'machine', state: 'awake' }])
  })
  const typedInto = (running: Running) =>
    (running.host.link_?.sent ?? []).flatMap((frame) => (frame.t === 'in' ? new TextDecoder().decode(frame.data) : []))
  test('keys typed while the link is gone reach the shell once it is back, in order', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    const again = { ...running, machine: new Machine(running.state as never, env, running.host) }
    const owner = await join(again, { who: user, owns: true, role: 'owner' })
    void say(again, owner, { t: 'hello', cols: 80, rows: 24 })
    for (const data of ['l', 's', '\r']) void say(again, owner, { t: 'in', data })
    await vi.waitFor(() => expect(typedInto(again)).toEqual(['l', 's', '\r']))
    expect(running.host.link_?.sent.findIndex((frame) => frame.t === 'open')).toBeLessThan(
      running.host.link_?.sent.findIndex((frame) => frame.t === 'in') ?? 0,
    )
  })
  test('a key typed into a machine asleep, or on its way there, wakes it and is typed once it is up', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await running.machine.sleep('idle')
    await say(running, owner, { t: 'in', data: 'a' })
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['a']))
    env.justBefore(/update machines set slept_at/, () => void say(running, owner, { t: 'in', data: 'b' }))
    await running.machine.sleep('idle')
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['b']))
    expect(await running.machine.state()).toBe('awake')
  })
  test('a key typed while the machine is being kept for its sleep wakes it again and is typed then', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    const { host } = running
    const before = host.link_
    let kept = (): void => undefined
    const snapshot = host.snapshot.bind(host)
    vi.spyOn(host, 'snapshot').mockImplementation(async () => {
      const taken = await snapshot()
      await new Promise<void>((settle) => (kept = settle))
      return taken
    })
    const asleep = running.machine.sleep('idle')
    await vi.waitFor(() => expect(host.calls).toContain('snapshot'))
    await say(running, owner, { t: 'in', data: 'a' })
    kept()
    await asleep
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['a']))
    expect(before?.sent.filter((frame) => frame.t === 'in')).toEqual([])
    expect(await running.machine.state()).toBe('awake')
  })
  test('keys nobody has added to for too long are dropped, and the rest are typed whole', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await running.machine.sleep('stopped')
    env.db.exec("update machines set held = 'flag'")
    for (let at = 0; at < 16; at++) await say(running, owner, { t: 'in', data: 'x'.repeat(65_536) })
    vi.setSystemTime(Date.now() + 10 * 60_000)
    await say(running, owner, { t: 'in', data: 'a' })
    vi.setSystemTime(Date.now() + 2 * 60_000)
    await say(running, owner, { t: 'in', data: 'b' })
    vi.setSystemTime(Date.now() + 2 * 60_000)
    env.db.exec('update machines set held = null')
    await say(running, owner, { t: 'in', data: 'c' })
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['a', 'b', 'c']))
  })
  test('a window that comes back from further than the shell has printed is given the screen', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24, since: 5000 })
    await ordend(running, { t: 'screen', session: 'session-1', seq: 10, cols: 80, rows: 24, data: '$ ' })
    expect(owner.of('screen')).toHaveLength(1)
  })
  test('a window that comes back to another shell than it read is given that one’s screen', async () => {
    const running = await machine(env, ID, user)
    const first = await ownerIn(running)
    await say(running, first, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'shell', session: 'session-1', id: 'second' })
    running.host.link_?.take()
    await say(running, first, { t: 'hello', cols: 80, rows: 24, since: 6, shell: 'first' })
    expect(running.host.link_?.take()).toContainEqual({ t: 'want', session: 'session-1', since: 0 })
    await say(running, first, { t: 'hello', cols: 80, rows: 24, since: 6, shell: 'second' })
    expect(running.host.link_?.take()).toContainEqual({ t: 'want', session: 'session-1', since: 6 })
  })
  test('somebody let in to type is told with it which shell runs', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const writer = await join(running, { who: idOf(WRITER), role: 'write' })
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'shell', session: 'session-1', id: 'first' })
    const before = writer.said.length
    await tell(running, 'typing', { 'x-orden-term': 'term-1', 'x-orden-typing': 'writers' })
    expect(writer.said.slice(before)).toEqual([
      { t: 'role', type: true, keys: true },
      { t: 'shell', id: 'first' },
    ])
  })
  test('how far a typist got is said to them alone, under the name they gave', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    await say(running, writer, { t: 'in', data: 'a', key: { shell: 'first', line: 'line', n: 1 } })
    const typed = running.host.link_?.take().find((one) => one.t === 'in')
    const line = typed?.t === 'in' ? typed.key?.line : undefined
    await ordend(running, { t: 'took', session: 'session-1', line: line ?? '', n: 1 })
    expect(writer.of('took')).toEqual([{ t: 'took', line: 'line', n: 1 }])
    expect(owner.of('took')).toEqual([])
  })
  test('a shell started again on a machine that sleeps wakes it', async () => {
    const running = await machine(env, ID, user)
    const owner = await join(running, { who: user, owns: true, role: 'owner' })
    expect(await running.machine.state()).toBe('asleep')
    await say(running, owner, { t: 'start' })
    await vi.waitFor(async () => expect(await running.machine.state()).toBe('awake'))
  })
  test('a numbered key is passed on or given back, and never kept', async () => {
    const running = await machine(env, ID, user)
    const owner = await join(running, { who: user, owns: true, role: 'owner' })
    const key = { shell: 'first', line: 'line', n: 1 }
    await say(running, owner, { t: 'in', data: 'a', key })
    expect(owner.of('back')).toEqual([{ t: 'back', line: 'line', n: 1 }])
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    expect(typedInto(running)).toEqual([])
    await say(running, owner, { t: 'in', data: 'a', key })
    expect(typedInto(running)).toEqual(['a'])
    owner.said.length = 0
    let n = 1
    while (!owner.of('refused').length) await say(running, owner, { t: 'in', data: 'a', key: { ...key, n: ++n } })
    await pass(1000)
    expect(owner.of('back')).toEqual([{ t: 'back', line: 'line', n }])
  })
  test('somebody who may type but not start the machine is told so when it sleeps', async () => {
    const running = await machine(env, ID, user)
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    await say(running, writer, { t: 'wake' })
    await vi.waitFor(() => expect(writer.of('refused')).toEqual([{ t: 'refused', error: 'owner' }]))
    expect(await running.machine.state()).toBe('asleep')
  })
  test('what the terminal answers a shell started again reaches it', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'ended', session: 'session-1', code: 0 })
    await say(running, owner, { t: 'start' })
    await say(running, owner, { t: 'in', data: '\x1b[?1;2c' })
    expect(typedInto(running)).toEqual(['\x1b[?1;2c'])
  })
  test('a key on its way when the shell ended starts no other shell', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const opens = () => (running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open').length
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    expect(opens()).toBe(1)
    await ordend(running, { t: 'ended', session: 'session-1', code: 0 })
    await say(running, owner, { t: 'in', data: 'a', key: { shell: 'shell-1', line: 'l', n: 1 } })
    await say(running, owner, { t: 'wake' })
    expect(opens()).toBe(0)
    expect(owner.of('back')).toHaveLength(1)
    expect(owner.of('ended')).toHaveLength(2)
    await say(running, owner, { t: 'start' })
    await say(running, owner, { t: 'wake' })
    expect(opens()).toBe(1)
    expect(owner.of('ended')).toHaveLength(2)
  })
  test('keys that wait are typed only for somebody who may still type', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await running.machine.sleep('idle')
    await say(running, writer, { t: 'in', data: 'a' })
    writer.close(4403)
    await say(running, owner, { t: 'in', data: 'b' })
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['b']))
  })
  test('what a terminal reports by itself wakes no machine, and is not typed into the next one', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await running.machine.sleep('idle')
    for (const data of ['\x1b[I', '\x1b[O\x1b[I']) await say(running, owner, { t: 'in', data })
    await pass(1000)
    expect(await running.machine.state()).toBe('asleep')
    await say(running, owner, { t: 'in', data: 'a' })
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['a']))
  })
  test('a key typed into a machine that may not wake is answered with why, and one typed long ago is let go', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await running.machine.sleep('stopped')
    env.db.exec("update machines set held = 'flag'")
    await say(running, owner, { t: 'in', data: 'a' })
    await vi.waitFor(() => expect(owner.of('refused')).toEqual([{ t: 'refused', error: 'flag' }]))
    env.db.exec('update machines set held = null')
    vi.setSystemTime(Date.now() + 3 * 60_000)
    await say(running, owner, { t: 'in', data: 'b' })
    await vi.waitFor(() => expect(typedInto(running)).toEqual(['b']))
  })
  test('whatever becomes of the link, the machine and the server, every key reaches the shell once, in order', async () => {
    const SEEDS = 40
    const STEPS = 40
    for (let seed = 1; seed <= SEEDS; seed++) {
      let at = seed * 7919
      const roll = (below: number) => {
        at = (Math.imul(at ^ (at >>> 15), 1 | at) + 0x6d2b79f5) | 0
        return (((at ^ (at >>> 14)) >>> 0) % 100_003) % below
      }
      let running = await machine(env, ID, user)
      const { host, state } = running
      const all = state.getWebSockets.bind(state)
      Object.assign(state, {
        getWebSockets: (tag?: string) => all(tag).filter((one) => one.readyState === 1),
      })
      const slow: (() => void)[] = []
      const goOn = () => {
        for (const settle of slow.splice(0)) settle()
      }
      const restore = host.restore.bind(host)
      vi.spyOn(host, 'restore').mockImplementation(async (id, from) => {
        if (from.backup) await new Promise<void>((settle) => slow.push(settle))
        await restore(id, from)
      })
      const snapshot = host.snapshot.bind(host)
      vi.spyOn(host, 'snapshot').mockImplementation(async () => {
        const taken = await snapshot()
        await new Promise<void>((settle) => slow.push(settle))
        return taken
      })
      const links: NonNullable<typeof host.link_>[] = []
      const link = host.link.bind(host)
      vi.spyOn(host, 'link').mockImplementation(async () => {
        const made = await link()
        if (host.link_) links.push(host.link_)
        return made
      })
      const heard = () =>
        links
          .flatMap(({ sent }) => {
            const opened = sent.findIndex((frame) => frame.t === 'open')
            const kept = sent.findIndex((frame) => frame.t === 'sleep')
            const heard = sent.slice(Math.max(0, opened), opened < 0 ? 0 : kept < 0 ? sent.length : kept)
            const words = heard.filter((frame) => frame.t === 'in')
            return words.map((frame) => ('data' in frame ? new TextDecoder().decode(frame.data) : ''))
          })
          .join('')
      let owner = await ownerIn(running)
      const arrive = async () => {
        owner = await join(running, { who: user, owns: true, role: 'owner' })
        void say(running, owner, { t: 'hello', cols: 80, rows: 24 })
      }
      await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
      let typed = ''
      const type = () => {
        const data = `<${String(typed.length)}>`
        typed += data
        void say(running, owner, { t: 'in', data })
      }
      const steps: Record<string, () => unknown> = {
        type,
        cut: () => host.link_?.close(),
        cutTwice: () => {
          host.link_?.close()
          host.failLinks = 1
        },
        sleep: () => void running.machine.sleep('idle'),
        goOn,
        noRoom: () => (host.failStart = true),
        noSnapshot: () => env.db.exec('update machines set snapshot = null, backup = \'{"id":"b"}\''),
        rejoin: () => {
          owner.readyState = 3
          return arrive()
        },
        restart: () => {
          if (heard() !== typed || slow.length) return
          owner.readyState = 3
          running = { ...running, machine: new Machine(running.state as never, env, host) }
          host.onSleep = () => void running.machine.fromOrdend({ t: 'saved' })
          return arrive()
        },
      }
      const names = [...Object.keys(steps), 'type', 'type', 'type', 'type']
      const did: string[] = []
      for (let step = 0; step < STEPS; step++) {
        const name = names[roll(names.length)] ?? 'type'
        did.push(name)
        await steps[name]?.()
        await pass([0, 0, 1, 50, 500][roll(5)] ?? 0)
        const why = `seed ${String(seed)}: ${did.join(' ')}`
        expect(typed.startsWith(heard()), `${why}: heard ${heard()} of ${typed}`).toBe(true)
      }
      Object.assign(host, { failStart: false, failLinks: 0 })
      await pass(2000)
      type()
      for (let turn = 0; turn < 5; turn++) {
        await pass(1000)
        goOn()
      }
      await pass(1000)
      expect(heard(), `seed ${String(seed)}: ${did.join(' ')}`).toBe(typed)
      owner.readyState = 3
    }
  }, 600_000)
  test('a wake finds the instance a cut-short sleep left running and links to it as it is', async () => {
    const running = await machine(env, ID, user)
    running.host.up = true
    await ownerIn(running)
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.calls).toEqual(['link'])
    expect(events()).toEqual(expect.arrayContaining([{ kind: 'wake', detail: 'running' }]))
  })
  test('a restore that never answers holds neither the wake nor the machine, and a removal no erase', async () => {
    const running = await machine(env, ID, user)
    const leaving = await machine(env, 'machine-2', user)
    leaving.host.remove = () => new Promise<void>(() => undefined)
    const erased = tell(leaving, 'erase')
    await ownerIn(running)
    await running.machine.sleep('stopped')
    env.db.prepare('update machines set snapshot = null where id = ?').run(ID)
    running.host.calls.length = 0
    running.host.hangRestore = true
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    expect(await running.machine.state()).toBe('awake')
    expect(owner.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
    const second = await ownerIn(running)
    expect(second.of('machine').map((one) => one.state)).toEqual(['starting', 'awake'])
    expect(running.host.link_?.take().filter((one) => one.t === 'open')).toEqual([])
    await pass(120_000)
    expect((await erased).status).toBe(503)
    expect(owner.of('note')).toEqual([{ t: 'note', note: 'restore' }])
    expect(running.host.link_?.take()).toEqual(
      expect.arrayContaining([{ t: 'open', session: 'session-1', cols: 80, rows: 24 }]),
    )
    expect(events()).toEqual(
      expect.arrayContaining([{ kind: 'failed', detail: 'restore: Error restore took longer than 120000 ms' }]),
    )
  })
  test('a backup that fails says why, without a word of the home', async () => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    running.host.failBackup = Object.assign(
      new Error('sandbox-shim returned truncated control data at /home/nib/secret-plans.md'),
      { name: 'SandboxProtocolError', code: 'SANDBOX_PROTOCOL_ERROR' },
    )
    await running.machine.sleep('stopped')
    expect(events().filter((one) => one.kind === 'failed')).toEqual([
      {
        kind: 'failed',
        detail: 'backup: SandboxProtocolError SANDBOX_PROTOCOL_ERROR sandbox-shim returned truncated control data at ~',
      },
    ])
    expect(running.host.calls.indexOf('snapshot')).toBeLessThan(running.host.calls.indexOf('backup /home/nib'))
    expect(machineRow().snapshot).toBe('snap-1')
  })
  test.each([
    ['the service switched off', "update online_service set value = 'off' where key = 'online'"],
    ['the account taken off the list', 'update users set online = 0'],
    ['a hold', "update machines set held = 'flag'"],
  ])('%s stops it at its next minute and keeps it stopped', async (_, sql) => {
    const running = await machine(env, ID, user)
    await ownerIn(running)
    env.db.exec(sql)
    await aMinute(running)
    expect(await running.machine.state()).toBe('asleep')
    await running.machine.wake()
    expect(await running.machine.state()).toBe('asleep')
  })
  test('the budget breaker gives an awake machine ten minutes and a line, then sleeps it', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    env.db
      .prepare("insert into machine_usage (user_id, month, awake_s, mem_gib_s) values ('someone', '2026-10', 1, 1e9)")
      .run()
    await aMinute(running)
    expect(await running.machine.state()).toBe('awake')
    expect(owner.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake', reason: 'budget' })
    for (let minute = 0; minute < 10; minute++) {
      await aMinute(running)
    }
    expect(await running.machine.state()).toBe('asleep')
    expect(owner.of('machine').at(-1)).toEqual({ t: 'machine', state: 'asleep', reason: 'budget' })
  })
  test('Resume types the agent’s own continue command, for the owner alone', async () => {
    expect(resumeOf('claude')).toBe('claude --continue\r')
    expect(resumeOf('codex')).toBe('codex resume --last\r')
    expect(resumeOf('bash')).toBeNull()
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    await ordend(running, {
      t: 'screen',
      session: 'session-1',
      seq: 0,
      cols: 80,
      rows: 24,
      data: '',
      restored: { at: 1, program: 'claude' },
    })
    running.host.link_?.take()
    await say(running, writer, { t: 'resume' })
    expect(writer.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    await say(running, owner, { t: 'resume' })
    const typed = running.host.link_?.take().find((one) => one.t === 'in')
    expect(typed && 'data' in typed && new TextDecoder().decode(typed.data)).toBe('claude --continue\r')
  })
  test('an address a program asks a browser for reaches one socket of the owner’s, the one that typed', async () => {
    const running = await machine(env, ID, user)
    const laptop = await join(running, { who: user, device: 'laptop', owns: true, role: 'owner' }, 'yes')
    const phone = await join(running, { who: user, device: 'phone', owns: true, role: 'owner' })
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    const reader = await join(running, { who: 'reader', role: 'read' })
    const url = 'https://github.com/login/device'
    await say(running, phone, { t: 'in', data: 'x' })
    await say(running, writer, { t: 'in', data: 'y' })
    await ordend(running, { t: 'browse', session: 'session-1', url })
    expect(phone.of('browse')).toEqual([{ t: 'browse', url }])
    expect(laptop.of('browse')).toEqual([])
    expect(writer.of('browse')).toEqual([])
    expect(reader.of('browse')).toEqual([])
    await say(running, laptop, { t: 'in', data: 'z' })
    await ordend(running, { t: 'browse', session: 'session-1', url })
    expect(laptop.of('browse')).toHaveLength(1)
    await ordend(running, { t: 'browse', session: 'session-2', url })
    expect(laptop.of('browse')).toHaveLength(1)
    expect(phone.of('browse')).toHaveLength(1)
  })
  test('opens past ten a minute are dropped, and the next minute opens again', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    for (let one = 0; one < 15; one++) {
      await ordend(running, {
        t: 'browse',
        session: 'session-1',
        url: `https://a.b/${String(one)}`,
      })
    }
    expect(owner.of('browse')).toHaveLength(10)
    vi.setSystemTime(Date.now() + 60_000)
    await ordend(running, { t: 'browse', session: 'session-1', url: 'https://a.b/next' })
    expect(owner.of('browse')).toHaveLength(11)
  })
  test('a sign-in callback is made on the machine for the owner alone, and its answer is theirs', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const writer = await join(running, { who: 'writer', role: 'write', typing: 'writers' })
    const url = 'http://localhost:54545/callback?code=c&state=s'
    running.host.link_?.take()
    await say(running, writer, { t: 'callback', url })
    expect(writer.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    expect(running.host.link_?.take()).toEqual([])
    await say(running, owner, { t: 'callback', url: 'http://10.0.0.1:80/admin' })
    expect(running.host.link_?.take()).toEqual([])
    await say(running, owner, { t: 'callback', url })
    expect(running.host.link_?.take()).toEqual([{ t: 'callback', session: 'session-1', url }])
    await ordend(running, { t: 'called', session: 'session-1', url, status: 302 })
    expect(owner.of('called')).toEqual([{ t: 'called', url, status: 302 }])
    expect(writer.of('called')).toEqual([])
  })
  test('a pasted picture goes down as bytes from who may type, and where it landed back to them', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    const reader = await join(running, { who: 'reader', role: 'read' })
    const id = '0123456789abcdef0123'
    running.host.link_?.take()
    await say(running, reader, { t: 'image', id, kind: 'png', part: 'AQI=', last: true })
    expect(reader.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    expect(running.host.link_?.take()).toEqual([])
    await say(running, owner, { t: 'image', id, kind: 'png', part: 'AQI=', last: true })
    expect(running.host.link_?.take()).toEqual([
      {
        t: 'image',
        session: 'session-1',
        id,
        kind: 'png',
        data: new Uint8Array([1, 2]),
        last: true,
      },
    ])
    const path = '/home/nib/.cache/orden/images/0123456789abcdef0123.png'
    await ordend(running, { t: 'image', session: 'session-1', id, path })
    expect(owner.of('image')).toEqual([{ t: 'image', id, path }])
    expect(reader.of('image')).toEqual([])
  })
  test('the audit never holds what anybody typed or saw', async () => {
    const secret = 'sk-ant-THIS-IS-A-SECRET-0123456789'
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    await say(running, owner, { t: 'in', data: `export KEY=${secret}\r` })
    await running.machine.webSocketMessage(
      owner as unknown as WebSocket,
      new TextEncoder().encode(secret).buffer as ArrayBuffer,
    )
    await ordend(running, {
      t: 'out',
      session: 'session-1',
      seq: 0,
      data: new TextEncoder().encode(secret),
    })
    await running.machine.sleep('stopped')
    const tables = (
      env.db.prepare("select name from sqlite_master where type = 'table'").all() as {
        name: string
      }[]
    ).map((one) => one.name)
    for (const table of tables) {
      if (table.startsWith('sqlite_') || table.includes('_search')) continue
      const rows = JSON.stringify(env.db.prepare(`select * from ${table}`).all())
      expect(rows.includes('THIS-IS-A-SECRET'), table).toBe(false)
    }
    for (const value of running.state.kept.values()) {
      expect(JSON.stringify(value).includes('THIS-IS-A-SECRET')).toBe(false)
    }
  })
  test('a route reaches the machine in the EU jurisdiction where there is one', async () => {
    const asked: string[] = []
    const eu = {
      idFromName: (name: string) => name,
      get: (id: unknown) => ({
        fetch: () => {
          asked.push(`eu ${String(id)}`)
          return Promise.resolve(new Response(null, { status: 204 }))
        },
      }),
    }
    const namespace = { ...eu, jurisdiction: (where: string) => (where === 'eu' ? eu : null) }
    const placed = testEnv({ MACHINES: namespace as unknown as DurableObjectNamespace })
    await askMachine(placed, ID, 'state')
    expect(asked).toEqual([`eu ${ID}`])
    placed.close()
  })
})
describe('a machine on a server of its own', () => {
  const ID = 'm_server'
  let user: string
  let owner: string
  beforeEach(async () => {
    ;({ owner } = await world())
    serviceOn()
    allow(OWNER)
    user = withSession(ID, ', host, server_id, price_month, price_currency', ", 'hetzner', 77, 14.5, 'EUR'")
  })
  async function server() {
    const running = await machine(env, ID, user)
    running.host.alwaysOn = true
    return running
  }
  const events = () =>
    (
      env.db.prepare('select kind, detail from machine_events where machine = ? order by id').all(ID) as {
        kind: string
        detail: string | null
      }[]
    ).map((one) => (one.detail ? `${one.kind} ${one.detail}` : one.kind))
  test('never sleeps, and keeps no snapshot, backup or meter of its own', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    expect(await running.machine.state()).toBe('awake')
    socket.close()
    for (let minute = 1; minute <= 60; minute++) {
      await aMinute(running)
    }
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.calls).toEqual(['start machine', 'link'])
    expect(env.db.prepare('select * from machine_usage where user_id = ?').all(user)).toEqual([])
  })
  test('a kill switch unlinks it and leaves the server as it is', async () => {
    const running = await server()
    await ownerIn(running)
    env.db.prepare("update online_service set value = 'off' where key = 'online'").run()
    await aMinute(running)
    expect(await running.machine.state()).toBe('asleep')
    expect(running.host.calls).toEqual(['start machine', 'link'])
    expect(running.host.link_?.closed).toBe(true)
  })
  const databaseAwayAt = (sql: RegExp) => {
    env.justBefore(sql, () => {
      throw new Error('the database is away')
    })
  }
  test('a server that answers while the database is away is awake, and listed as awake once it is back', async () => {
    env.db.prepare('update machines set server_id = null where id = ?').run(ID)
    const running = await server()
    running.host.failLinks = 1
    await ownerIn(running)
    const listed = () => env.db.prepare('select state from machines where id = ?').get(ID)
    databaseAwayAt(/update machines set state/)
    await later(running, 10_000)
    expect(await running.machine.state()).toBe('awake')
    expect(listed()).toEqual({ state: 'starting' })
    await aMinute(running)
    expect(listed()).toEqual({ state: 'awake' })
    expect(running.host.calls).toEqual(['start machine', 'link', 'link'])
  })
  test('a minute the database missed is followed by the next', async () => {
    const running = await server()
    await ownerIn(running)
    databaseAwayAt(/from online_service/)
    await aMinute(running)
    expect(await running.machine.state()).toBe('awake')
    env.db.prepare("update online_service set value = 'off' where key = 'online'").run()
    expect(await aMinute(running)).toBe(true)
    expect(await running.machine.state()).toBe('asleep')
  })
  test('a server still setting itself up is waited for on the alarm, then awake', async () => {
    env.db.prepare('update machines set server_id = null where id = ?').run(ID)
    const running = await server()
    running.host.failLinks = 3
    const socket = await ownerIn(running)
    expect(await running.machine.state()).toBe('starting')
    expect(socket.of('machine').at(-1)).toEqual({ t: 'machine', state: 'starting' })
    for (let tries = 0; tries < 3; tries++) {
      await later(running, 10_000)
    }
    expect(await running.machine.state()).toBe('awake')
    expect(socket.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
    expect(running.host.calls).toEqual(['start machine', 'link', 'link', 'link', 'link'])
    expect(events()).toContain('wake fresh')
    expect(events().filter((one) => one.startsWith('failed'))).toEqual([])
  })
  test('a server that never comes up says so after twenty minutes', async () => {
    env.db.prepare('update machines set server_id = null where id = ?').run(ID)
    const running = await server()
    running.host.failLinks = 1000
    const socket = await ownerIn(running)
    for (let tries = 0; tries <= 120 && (await running.machine.state()) === 'starting'; tries++) {
      await later(running, 10_000)
    }
    expect(await running.machine.state()).toBe('asleep')
    expect(socket.of('machine').at(-1)).toEqual({
      t: 'machine',
      state: 'asleep',
      reason: 'restart',
    })
    expect(running.host.calls).not.toContain('reboot')
  })
  test('one made before that does not answer its wake is power-cycled', async () => {
    const running = await server()
    running.host.failLinks = 1000
    await ownerIn(running)
    expect(await running.machine.state()).toBe('starting')
    for (let tries = 0; tries < 18; tries++) {
      await later(running, 10_000)
    }
    expect(running.host.calls).toContain('reboot')
    running.host.failLinks = 0
    await later(running, 10_000)
    expect(await running.machine.state()).toBe('awake')
  })
  test('the health path: a ordend that keeps going quiet is restarted through its link', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    await say(running, socket, { t: 'hello', cols: 80, rows: 24 })
    const first = running.host.link_
    if (first) first.silent = true
    await pass(QUIET_FOR + PING_EVERY)
    expect(running.host.calls).toEqual(['start machine', 'link', 'link'])
    expect(running.host.link_?.sent.some((frame) => frame.t === 'restart')).toBe(false)
    const second = running.host.link_
    if (second) second.silent = true
    await pass(QUIET_FOR + PING_EVERY)
    expect(running.host.calls).toEqual(['start machine', 'link', 'link', 'link'])
    expect(running.host.link_?.sent.some((frame) => frame.t === 'restart')).toBe(true)
    expect(events()).toEqual(expect.arrayContaining(['relink', 'restart silent']))
    expect(await running.machine.state()).toBe('awake')
  })
  test('a shell that ended stays ended when the link comes back, until somebody starts it (lxorb/orden-issues#3034)', async () => {
    const running = await server()
    const owner = await ownerIn(running)
    const opens = () => (running.host.link_?.take() ?? []).filter((frame) => frame.t === 'open').length
    const relinked = async () => {
      const links = running.host.calls.length
      running.host.link_?.close()
      await vi.waitFor(() => expect(running.host.calls.length).toBeGreaterThan(links))
      await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    }
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    expect(opens()).toBe(1)
    await relinked()
    expect(opens()).toBe(1)
    await ordend(running, { t: 'ended', session: 'session-1', code: 0 })
    await relinked()
    expect(opens()).toBe(0)
    await say(running, await ownerIn(running), { t: 'hello', cols: 80, rows: 24, since: 0 })
    await say(running, await ownerIn(running), { t: 'hello', cols: 80, rows: 24, shell: 'shell-1' })
    expect(opens()).toBe(0)
    await say(running, owner, { t: 'start' })
    expect(opens()).toBe(1)
  })
  test('a shell stopped with its machine is not one that ended', async () => {
    const running = await machine(env, ID, user)
    const owner = await ownerIn(running)
    await say(running, owner, { t: 'hello', cols: 80, rows: 24 })
    const before = running.host.link_
    await running.machine.sleep('idle')
    before?.say({ t: 'ended', session: 'session-1', code: null })
    await pass(0)
    await say(running, owner, { t: 'start' })
    await vi.waitFor(async () => expect(await running.machine.state()).toBe('awake'))
    expect(owner.of('ended')).toEqual([])
  })
  test('a ordend that ended is linked again within seconds of being back', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    await say(running, socket, { t: 'hello', cols: 80, rows: 24 })
    running.host.failLinks = 1
    running.host.link_?.close()
    await vi.waitFor(async () => {
      expect(await running.machine.state()).toBe('starting')
    })
    expect(running.state.alarm).not.toBeNull()
    expect((running.state.alarm ?? 0) - Date.now()).toBeLessThanOrEqual(1_000)
    vi.setSystemTime(Date.now() + 1_000)
    await fire(running)
    expect(await running.machine.state()).toBe('awake')
    expect(socket.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
    expect(running.host.calls).toEqual(['start machine', 'link', 'link', 'link'])
  })
  test('looks for one that stays away less often as time goes on, and every ten seconds at most', async () => {
    const running = await server()
    await ownerIn(running)
    running.host.failLinks = 1000
    running.host.link_?.close()
    await vi.waitFor(async () => {
      expect(await running.machine.state()).toBe('starting')
    })
    const gaps: number[] = []
    for (let look = 0; look < 12; look++) {
      const due = running.state.alarm ?? 0
      gaps.push(due - Date.now())
      vi.setSystemTime(due)
      await fire(running)
    }
    expect(gaps[0]).toBeLessThanOrEqual(1_000)
    for (let at = 1; at < gaps.length; at++) {
      expect(gaps[at]).toBeGreaterThanOrEqual(gaps[at - 1] ?? 0)
    }
    expect(gaps.at(-1)).toBe(10_000)
  })
  test('a link that closes twice in a minute is made again both times, and ordend keeps its shells', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    await say(running, socket, { t: 'hello', cols: 80, rows: 24 })
    for (let closes = 1; closes <= 2; closes++) {
      running.host.link_?.close()
      await vi.waitFor(() => {
        expect(running.host.calls.filter((one) => one === 'link')).toHaveLength(1 + closes)
        expect(socket.of('machine').at(-1)).toEqual({ t: 'machine', state: 'awake' })
      })
    }
    expect(running.host.link_?.sent.some((frame) => frame.t === 'restart')).toBe(false)
    expect(events()).not.toContain('restart silent')
    expect(await running.machine.state()).toBe('awake')
  })
  test('a ordend that will not link is waited for, then the server power-cycled', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    if (running.host.link_) running.host.link_.silent = true
    running.host.failLinks = 1000
    await pass(QUIET_FOR + PING_EVERY)
    expect(await running.machine.state()).toBe('starting')
    expect(running.host.calls).not.toContain('snapshot')
    expect(running.host.calls).not.toContain('stop')
    for (let tries = 0; tries < 18; tries++) {
      await later(running, 10_000)
    }
    expect(running.host.calls).toContain('reboot')
    expect(events()).toContain('reboot')
    running.host.failLinks = 0
    await later(running, 10_000)
    expect(await running.machine.state()).toBe('awake')
    const states = socket.of('machine').map((one) => one.state)
    expect(states.slice(states.indexOf('awake') + 1)).not.toContain('asleep')
  })
  test('its owner’s Stop is Restart: ordend starts again, the server stays', async () => {
    const running = await server()
    await ownerIn(running)
    door.asked.length = 0
    const answer = await call(env, '/v2/online/machine/stop', { token: owner, body: {} })
    expect(answer.status).toBe(200)
    expect(door.asked.at(-1)?.headers.get('x-orden-machine')).toBe('restart')
    await tell(running, 'restart', { 'x-orden-who': user })
    expect(running.host.link_?.sent.at(-1)).toEqual({ t: 'restart' })
    expect(await running.machine.state()).toBe('awake')
  })
  test('an End said while ordend cannot be reached is said once it is, so no program runs on', async () => {
    const running = await server()
    await ownerIn(running)
    if (running.host.link_) running.host.link_.silent = true
    running.host.failLinks = 1000
    await pass(QUIET_FOR + PING_EVERY)
    expect(await running.machine.state()).toBe('starting')
    await tell(running, 'end', { 'x-orden-session': 'session-1' })
    running.host.failLinks = 0
    await later(running, 10_000)
    expect(await running.machine.state()).toBe('awake')
    expect(running.host.link_?.sent).toContainEqual({ t: 'close', session: 'session-1' })
    const said = running.host.link_
    said?.close()
    await vi.waitFor(() => {
      expect(running.host.link_).not.toBe(said)
    })
    expect(running.host.link_?.sent).not.toContainEqual({ t: 'close', session: 'session-1' })
  })
  test('Settings’ list is what ordend says it has, asked down the link; nothing without one', async () => {
    const running = await server()
    await ownerIn(running)
    const asked = tell(running, 'sessions')
    await vi.waitFor(() => {
      expect(running.host.link_?.sent).toContainEqual({ t: 'list' })
    })
    const sessions = [{ session: 'session-1', program: 'vim', title: null, alive: true, at: 3 }]
    await ordend(running, { t: 'sessions', sessions })
    expect(await (await asked).json()).toEqual({ sessions })
    const unanswered = tell(running, 'sessions')
    await pass(3_000)
    expect(await (await unanswered).json()).toEqual({ sessions: null })
  })
  test('the admin’s Reboot power-cycles it and waits for it', async () => {
    const running = await server()
    await ownerIn(running)
    await tell(running, 'reboot')
    expect(running.host.calls.at(-1)).toBe('reboot')
    expect(await running.machine.state()).toBe('starting')
    await later(running, 10_000)
    expect(await running.machine.state()).toBe('awake')
  })
  test('a disk nearly full is said under every screen, and to whoever joins', async () => {
    const running = await server()
    const socket = await ownerIn(running)
    const activity = (used: number) => ({
      at: Date.now(),
      output: 0,
      cpu: 0,
      net: 0,
      homeBytes: 1,
      disk: { used, total: 160e9 },
    })
    await ordend(running, { t: 'activity', activity: activity(100e9) })
    expect(socket.of('note')).toEqual([])
    await ordend(running, { t: 'activity', activity: activity(150e9) })
    await ordend(running, { t: 'activity', activity: activity(151e9) })
    expect(socket.of('note')).toEqual([{ t: 'note', note: 'disk' }])
    const late = await join(running, { who: user, owns: true, role: 'owner' })
    expect(late.of('note')).toEqual([{ t: 'note', note: 'disk' }])
    await aMinute(running)
    const row = env.db.prepare('select disk_used, disk_total from machines where id = ?').get(ID)
    expect(row).toEqual({ disk_used: 151e9, disk_total: 160e9 })
  })
  test('the cost gate: a server is made only while its price fits under the ceiling', async () => {
    env.db
      .prepare("insert into machine_usage (user_id, month, awake_s, mem_gib_s) values ('someone', '2026-10', 1, 1e9)")
      .run()
    await knock('term-1', owner)
    expect(door.asked.at(-1)?.headers.get('x-orden-wake')).toBe('yes')
    env.db.prepare('update machines set server_id = null where id = ?').run(ID)
    await knock('term-1', owner)
    expect(door.asked.at(-1)?.headers.get('x-orden-wake')).toBe('budget')
    env.db.prepare('delete from machine_usage').run()
    const { budgetLeft, mayCost } = await import('../src/sync-server-machines/src/machines/budget')
    expect(await budgetLeft(env, 30, Date.now())).toBeCloseTo(30)
    expect(await mayCost(env, 30, Date.now(), 14.5, 'EUR')).toBe(true)
    expect(await mayCost(env, 30, Date.now(), 25, 'EUR')).toBe(false)
    env.db.prepare('update machines set server_id = 77 where id = ?').run(ID)
    expect(await budgetLeft(env, 30, Date.now())).toBeCloseTo(30 - 14.5 * 1.25)
  })
  test('a start the host refuses for the budget tells the socket and sleeps', async () => {
    const { HostRefused } = await import('../src/sync-server-machines/src/machines/hetzner-host')
    const running = await server()
    running.host.start = () => Promise.reject(new HostRefused('budget'))
    const socket = await ownerIn(running)
    expect(socket.of('refused')).toEqual([{ t: 'refused', error: 'budget' }])
    expect(await running.machine.state()).toBe('asleep')
  })
  test('without its secrets a Hetzner machine is refused as off, and the admin is told why', async () => {
    const bare = testEnv({ MACHINES: door.MACHINES })
    const { whyNotWake } = await import('../src/sync-server-machines/src/machines/gate')
    bare.db.prepare("update online_service set value = 'on' where key = 'online'").run()
    bare.db.prepare("insert into users (id, email, created_at, online) values ('u1', 'a@b.ch', 1, 1)").run()
    bare.db.prepare("insert into machines (id, user_id, created_at, host) values ('m_1', 'u1', 1, 'hetzner')").run()
    expect(await whyNotWake(bare, 'u1', Date.now())).toBe('off')
    const { hetznerMissing } = await import('../src/sync-server-machines/src/machines/hetzner-host')
    expect(hetznerMissing(bare)).toEqual(['HETZNER_TOKEN', 'MACHINE_TUNNEL_TOKEN', 'CF_ACCOUNT_ID', 'CF_ZONE_ID'])
    bare.db.prepare("update machines set host = 'cloudflare' where id = 'm_1'").run()
    expect(await whyNotWake(bare, 'u1', Date.now())).toBeNull()
    bare.close()
  })
  test('a machine made from now on is a Hetzner one', async () => {
    env.db.prepare('delete from term_sessions').run()
    env.db.prepare('delete from machines').run()
    await call(env, '/v2/online/terms', { token: owner, body: {} })
    const row = env.db.prepare('select host from machines where user_id = ?').get(user)
    expect(row).toEqual({ host: 'hetzner' })
  })
  test('erasing it takes the server and everything made for it', async () => {
    const running = await server()
    await ownerIn(running)
    const answer = await tell(running, 'erase', { 'x-orden-id': ID })
    expect(answer.status).toBe(204)
    expect(running.host.calls.at(-1)).toBe('remove')
    expect(running.host.calls).not.toContain('stop')
  })
  test('a server that cannot be deleted yet answers so, and is asked again', async () => {
    const running = await server()
    running.host.remove = () => Promise.reject(new Error('rate_limit_exceeded'))
    const answer = await tell(running, 'erase', { 'x-orden-id': ID })
    expect(answer.status).toBe(503)
  })
  test('the admin’s routes: Reboot, the host, the emergency key, the server removed', async () => {
    env.db.prepare("update online_service set value = ? where key = 'admin'").run(user)
    const admin = (path: string, body: object = {}) => call(env, `/v2/online/admin${path}`, { token: owner, body })
    const asked = () => door.asked.at(-1)?.headers
    expect((await call(env, '/v2/online/admin', { token: owner })).json).toMatchObject({
      hetzner: { missing: [] },
    })
    expect((await admin(`/machines/${ID}/reboot`)).status).toBe(200)
    expect(asked()?.get('x-orden-machine')).toBe('reboot')
    expect((await admin(`/machines/${ID}/host`, { host: 'cloudflare' })).json).toEqual({
      host: 'cloudflare',
    })
    expect(asked()?.get('x-orden-host')).toBe('cloudflare')
    expect((await admin(`/machines/${ID}/host`, { host: 'aws' })).status).toBe(400)
    const { Cloud } = await import('./hetzner-cloud')
    const cloud = new Cloud()
    cloud.firewalls.push({ id: 5, name: 'orden-server', labels: { 'orden-machine': ID }, rules: [] })
    vi.stubGlobal('fetch', cloud.fetch)
    try {
      expect((await admin(`/machines/${ID}/ssh`, { key: 'not a key' })).status).toBe(400)
      const key = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIK0wmN/Cr3JXqmLW7u+g9pTh+wyqDHpSQEIQczXkVx9q e@x'
      expect((await admin(`/machines/${ID}/ssh`, { key })).json).toEqual({ ssh: true })
      expect(cloud.firewalls[0]?.rules).toEqual([expect.objectContaining({ port: '22' })])
      expect(env.db.prepare('select ssh_key from machines where id = ?').get(ID)).toEqual({
        ssh_key: key,
      })
      expect((await admin(`/machines/${ID}/ssh`, { key: '' })).json).toEqual({ ssh: false })
      expect(cloud.firewalls[0]?.rules).toEqual([])
    } finally {
      vi.unstubAllGlobals()
    }
    expect((await admin(`/machines/${ID}/remove`)).json).toEqual({ removed: true })
    expect(asked()?.get('x-orden-machine')).toBe('erase')
    expect(env.db.prepare('select server_id, price_month, state from machines where id = ?').get(ID)).toEqual({
      server_id: null,
      price_month: null,
      state: 'asleep',
    })
  })
  test('moving a container here saves its home once more, whatever its age', async () => {
    env.db
      .prepare("update machines set host = 'cloudflare', server_id = null, backup_at = ? where id = ?")
      .run(Date.now(), ID)
    const running = await machine(env, ID, user)
    await ownerIn(running)
    await tell(running, 'host', { 'x-orden-host': 'hetzner' })
    expect(running.host.calls).toEqual(['start machine', 'link', 'snapshot', 'backup /home/nib', 'stop'])
    expect(env.db.prepare('select host from machines where id = ?').get(ID)).toEqual({
      host: 'hetzner',
    })
    expect(running.state.kept.get('host')).toBe('hetzner')
  })
})
describe('the hub’s machine frame', () => {
  test('reaches every device of the owner, and no guest', async () => {
    const { hub, connect } = await import('./hub-fakes')
    const { hub: made } = hub(env)
    const laptop = connect(made, { device: 'device-laptop', who: 'owner-id' })
    const guest = connect(made, { device: 'device-guest', who: 'owner-id', guest: true })
    await made.fetch(
      new Request('https://hub.invalid/machine', {
        headers: { 'x-orden-hub': 'machine', 'x-orden-state': 'starting' },
      }),
    )
    expect(laptop.take()).toEqual([{ t: 'machine', state: 'starting' }])
    expect(guest.take()).toEqual([])
    await made.fetch(new Request('https://hub.invalid/terms', { headers: { 'x-orden-hub': 'terms' } }))
    expect(laptop.take()).toEqual([{ t: 'terms' }])
    expect(guest.take()).toEqual([])
  })
})
describe('the dev host', () => {
  test('drives a ordend on this computer and refuses any other address', async () => {
    const { DevHost } = await import('../src/sync-server-machines/src/machines/host')
    const local = testEnv({ MACHINE_DEV_ORDEND: 'http://127.0.0.1:7680', MACHINE_DEV_SECRET: 's' })
    const remote = testEnv({ MACHINE_DEV_ORDEND: 'http://203.0.113.9:7680' })
    expect(DevHost.of(local)).toBeInstanceOf(DevHost)
    expect(DevHost.of(remote)).toBeNull()
    expect(DevHost.of(env)).toBeNull()
    local.close()
    remote.close()
  })
})
describe('one device at a time (issue 1055)', () => {
  const ID = 'm_test'
  let user: string
  beforeEach(async () => {
    await world()
    serviceOn()
    allow(OWNER)
    user = withSession(ID)
  })
  const bytes = (text: string) => new TextEncoder().encode(text)
  const hold = (running: Running) =>
    (running.state.kept.get('hold:session-1') ?? null) as { device: string; name: string } | null
  async function on(running: Running, device: string, since?: number): Promise<MachineSocket> {
    const socket = await join(
      running,
      { who: user, owns: true, role: 'owner', device, name: `${device}’s screen` },
      'yes',
    )
    await say(running, socket, {
      t: 'hello',
      cols: 80,
      rows: 24,
      hold: true,
      ...(since === undefined ? {} : { since }),
    })
    return socket
  }
  async function closed(running: Running, socket: MachineSocket) {
    socket.close(1006, 'gone')
    await running.machine.webSocketClose(socket as unknown as WebSocket)
    running.state.drop(socket as never)
  }
  test('the first device holds it; the second is told by whom and since when, and gets nothing', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const at = Date.now()
    vi.setSystemTime(at + 5_000)
    const phone = await on(running, 'phone')
    expect(laptop.of('held')).toEqual([])
    expect(phone.of('held')).toEqual([{ t: 'held', by: 'laptop’s screen', since: at, taken: false }])
    running.host.link_?.take()
    await ordend(running, { t: 'out', session: 'session-1', seq: 0, data: bytes('hi') })
    expect(laptop.bytes).toHaveLength(1)
    expect(phone.bytes).toHaveLength(0)
    await say(running, phone, { t: 'in', data: 'rm -rf ~\r' })
    await running.machine.webSocketMessage(phone as unknown as WebSocket, new ArrayBuffer(3))
    await say(running, phone, { t: 'size', cols: 40, rows: 10 })
    await say(running, phone, { t: 'start' })
    expect(running.host.link_?.take()).toEqual([])
  })
  test('a device that closes is closed back, so a phone lets the socket go at once (lxorb/orden-issues#1508)', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const closing = vi.spyOn(laptop, 'close')
    await running.machine.webSocketClose(laptop as unknown as WebSocket)
    expect(closing.mock.calls).toEqual([[1000]])
  })
  test('Take over hands it to the new device at once; the old one is told and can take it back', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    await ordend(running, { t: 'out', session: 'session-1', seq: 0, data: bytes('build…') })
    const phone = await on(running, 'phone')
    running.host.link_?.take()
    await say(running, phone, { t: 'take' })
    expect(phone.of('hold')).toEqual([{ t: 'hold' }])
    expect(laptop.of('held')).toEqual([{ t: 'held', by: 'phone’s screen', since: Date.now(), taken: true }])
    expect(hold(running)?.device).toBe('phone')
    await say(running, phone, { t: 'hello', cols: 40, rows: 20, hold: true })
    const told = running.host.link_?.take() ?? []
    expect(told).toContainEqual({ t: 'want', session: 'session-1', since: 0 })
    expect(told).toContainEqual({ t: 'size', session: 'session-1', cols: 40, rows: 20 })
    expect(told.filter((one) => one.t === 'close' || one.t === 'open')).toEqual([])
    await ordend(running, { t: 'out', session: 'session-1', seq: 0, data: bytes('build… done') })
    expect(phone.bytes).toHaveLength(1)
    expect(laptop.bytes).toHaveLength(1)
    await say(running, laptop, { t: 'in', data: 'x' })
    expect(running.host.link_?.take()).toEqual([])
    await say(running, laptop, { t: 'take' })
    expect(laptop.of('hold')).toEqual([{ t: 'hold' }])
    expect(phone.of('held').at(-1)).toMatchObject({ by: 'laptop’s screen', taken: true })
    await say(running, laptop, { t: 'hello', cols: 80, rows: 24, hold: true, since: 6 })
    expect(running.host.link_?.take()).toContainEqual({
      t: 'want',
      session: 'session-1',
      since: 6,
    })
  })
  test('scrollback: the new holder is sent the whole screen, and the one held off is not', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const phone = await on(running, 'phone')
    await say(running, phone, { t: 'take' })
    await say(running, phone, { t: 'hello', cols: 80, rows: 24, hold: true })
    await ordend(running, {
      t: 'screen',
      session: 'session-1',
      seq: 5000,
      cols: 80,
      rows: 24,
      data: 'line 1\r\n…line 5000',
    })
    expect(phone.of('screen')).toEqual([{ t: 'screen', seq: 5000, cols: 80, rows: 24, data: 'line 1\r\n…line 5000' }])
    expect(laptop.of('screen')).toEqual([])
  })
  test('two devices taking over at once end with exactly one holder', async () => {
    const running = await machine(env, ID, user)
    await on(running, 'laptop')
    const phone = await on(running, 'phone')
    const tablet = await on(running, 'tablet')
    await Promise.all([say(running, phone, { t: 'take' }), say(running, tablet, { t: 'take' })])
    const holding = [phone, tablet].filter((one) => one.of('held').at(-1)?.taken !== true)
    expect(holding).toHaveLength(1)
    expect(hold(running)?.device).toBe(holding[0] === phone ? 'phone' : 'tablet')
    const other = holding[0] === phone ? tablet : phone
    expect(other.of('held').at(-1)).toMatchObject({ taken: true })
  })
  test('two devices opening a free session at once: one holds it, the other is held off', async () => {
    const running = await machine(env, ID, user)
    const [laptop, phone] = await Promise.all([on(running, 'laptop'), on(running, 'phone')])
    const held = [laptop, phone].filter((one) => one.of('held').length > 0)
    expect(held).toHaveLength(1)
    expect(hold(running)?.device).toBe(held[0] === laptop ? 'phone' : 'laptop')
  })
  test('a drop keeps it for the grace, and a device back within it holds it still', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const phone = await on(running, 'phone')
    await closed(running, laptop)
    await pass(HOLD_GRACE - 5_000)
    expect(phone.of('hold')).toEqual([])
    const back = await on(running, 'laptop', 2)
    expect(back.of('held')).toEqual([])
    await pass(10_000)
    expect(phone.of('hold')).toEqual([])
    expect(hold(running)?.device).toBe('laptop')
  })
  test('a device that does not come back lets go after the grace, and the one waiting has it', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const phone = await on(running, 'phone')
    await closed(running, laptop)
    phone.beatAt = new Date(Date.now() + HOLD_GRACE)
    await pass(HOLD_GRACE + 100)
    expect(phone.of('hold')).toEqual([{ t: 'hold' }])
    expect(hold(running)?.device).toBe('phone')
  })
  test('a device that crashed with its socket half open is let go of, and never holds it for ever', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    vi.setSystemTime(Date.now() + 10 * 60_000)
    laptop.beatAt = new Date()
    const phone = await on(running, 'phone')
    expect(phone.of('held')).toHaveLength(1)
    expect(laptop.closedWith).toBeNull()
    vi.setSystemTime(Date.now() + HOLD_QUIET + 1_000)
    phone.beatAt = new Date()
    await say(running, phone, { t: 'hello', cols: 80, rows: 24, hold: true })
    expect(laptop.closedWith?.code).toBe(4408)
    phone.beatAt = new Date(Date.now() + HOLD_GRACE)
    await pass(HOLD_GRACE + 100)
    expect(phone.of('hold')).toEqual([{ t: 'hold' }])
  })
  test('closing the tab lets go at once', async () => {
    const running = await machine(env, ID, user)
    const laptop = await on(running, 'laptop')
    const phone = await on(running, 'phone')
    await say(running, laptop, { t: 'leave' })
    expect(phone.of('hold')).toEqual([{ t: 'hold' }])
    expect(hold(running)?.device).toBe('phone')
  })
  test('who may only watch, and an Orden from before the lock, are never held off', async () => {
    const running = await machine(env, ID, user)
    await on(running, 'laptop')
    const reader = await join(running, { who: 'reader', device: 'theirs' })
    await say(running, reader, { t: 'hello', cols: 80, rows: 24, hold: true })
    const older = await join(running, { who: user, owns: true, role: 'owner', device: 'old' })
    await say(running, older, { t: 'hello', cols: 80, rows: 24 })
    await ordend(running, { t: 'out', session: 'session-1', seq: 0, data: bytes('hi') })
    expect(reader.of('held')).toEqual([])
    expect(older.of('held')).toEqual([])
    expect(reader.bytes).toHaveLength(1)
    expect(older.bytes).toHaveLength(1)
    await say(running, reader, { t: 'take' })
    expect(reader.of('refused')).toEqual([{ t: 'refused', error: 'role' }])
    expect(hold(running)?.device).toBe('laptop')
  })
  test('ending the session lets go of its lock', async () => {
    const running = await machine(env, ID, user)
    await on(running, 'laptop')
    expect(hold(running)).not.toBeNull()
    await tell(running, 'end', { 'x-orden-session': 'session-1' })
    expect(hold(running)).toBeNull()
  })
})
