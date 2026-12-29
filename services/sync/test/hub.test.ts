import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { readFrame } from '../src/sync-server-engine/src/hub/frames'
import { call, signIn, type TestEnv, testEnv, pastGuest } from './harness'
import { computer, connect, hub, type Hubs, hubs, send } from './hub-fakes'

const T0 = Date.UTC(2026, 8, 30, 12)
const KEY = 'k'.repeat(43)
const at = (ms: number) => vi.setSystemTime(T0 + ms)
describe('a hub socket', () => {
  test('asks the runtime to answer beats without waking the hub', () => {
    const env = testEnv()
    const { state } = hub(env)
    expect(state.autoResponse).toEqual({ request: 'beat', response: 'ok' })
  })
  test('reads no time off a frame', () => {
    expect(readFrame(JSON.stringify({ t: 'idle', since: 5 }))).toEqual({ t: 'idle' })
    expect(readFrame(JSON.stringify({ t: 'active', at: 1 }))).toEqual({ t: 'active' })
    expect(readFrame('beat')).toBeNull()
  })
  test('drops what a device from before #393 asks of web logins, and takes its hello', () => {
    for (const frame of [
      { t: 'acquire', key: KEY, take: true },
      { t: 'release', key: KEY },
      { t: 'flushed', key: KEY },
      { t: 'want-key', commitment: KEY },
      { t: 'want-key', pub: KEY },
      { t: 'grant-key', to: 'device-laptop', wrapped: KEY, generation: 1 },
    ]) {
      expect(readFrame(JSON.stringify(frame)), frame.t).toBeNull()
    }
    const hello = { t: 'hello', device: 'device-laptop', name: 'Laptop', platform: 'windows' }
    expect(readFrame(JSON.stringify({ ...hello, app: '0.15.0', pub: KEY }))).toEqual({
      ...hello,
      app: '0.15.0',
    })
  })
})
test('a hello that cannot be written down ends the socket, so that the device comes again and says it anew', async () => {
  const env = testEnv()
  const running = hubs(env)
  const laptop = await computer(env, running, 'late@example.com', 'Laptop')
  const { hub: made } = running.of(laptop.user)
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const down = vi.spyOn(env.DB, 'prepare').mockImplementation(() => {
    throw new Error('the database is unwell')
  })
  await send(made, laptop.socket, { t: 'hello', device: laptop.id, name: 'Laptop', platform: 'windows', app: '1.0.0' })
  expect(laptop.socket.closedWith?.code).toBe(1011)
  await expect(made.webSocketError(laptop.socket as unknown as WebSocket)).resolves.toBeUndefined()
  down.mockRestore()
  quiet.mockRestore()
})
describe('ending a device', () => {
  let env: TestEnv
  let running: Hubs
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(0)
    env = testEnv()
    running = hubs(env)
    env.HUB = running.HUB
  })
  afterEach(() => vi.useRealTimers())
  test('closes its socket, ends its session and takes the web key wrapped to it, and only its own', async () => {
    const laptop = await computer(env, running, 'end@example.com', 'Laptop')
    const desktop = await computer(env, running, 'end@example.com', 'Desktop')
    const wrap = env.db.prepare(`insert into web_keys (user_id, device_id, wrapped, generation) values (?, ?, 'w', 1)`)
    wrap.run(laptop.user, laptop.id)
    wrap.run(desktop.user, desktop.id)
    const ended = await call(env, `/v1/sessions/${laptop.session}`, {
      method: 'DELETE',
      token: desktop.token,
    })
    expect(ended.status).toBe(200)
    expect(laptop.socket.closedWith).toEqual({ code: 1008, reason: 'this device was signed out' })
    expect(desktop.socket.closedWith).toBeNull()
    expect((await call(env, '/v1/me', { token: laptop.token })).status).toBe(401)
    expect(env.db.prepare('select device_id as device from web_keys').all()).toEqual([{ device: desktop.id }])
    expect(env.db.prepare('select id from devices where revoked_at is not null').all()).toEqual([{ id: laptop.id }])
  })
  test('is what ending every other session does, and signing out', async () => {
    const laptop = await computer(env, running, 'all@example.com', 'Laptop')
    const desktop = await computer(env, running, 'all@example.com', 'Desktop')
    const tablet = await computer(env, running, 'all@example.com', 'Tablet')
    const others = await call(env, '/v1/sessions', { method: 'DELETE', token: tablet.token })
    expect(others.status).toBe(200)
    expect(laptop.socket.closedWith?.code).toBe(1008)
    expect(desktop.socket.closedWith?.code).toBe(1008)
    expect(tablet.socket.closedWith).toBeNull()
    const out = await call(env, '/v1/auth/signout', { method: 'POST', token: tablet.token })
    expect(out.status).toBe(200)
    expect(tablet.socket.closedWith?.code).toBe(1008)
  })
  test('is what putting the old address back does, for every device and connected app', async () => {
    const laptop = await computer(env, running, 'taken@example.com', 'Laptop')
    env.db
      .prepare(`insert into cached (scope, key, value, until) values ('address-undo', ?, ?, 9e15)`)
      .run(await sha256('undo'), `${laptop.user}:mine@example.com:taken@example.com`)
    env.db
      .prepare(
        `insert into oauth_codes (code_hash, client_id, user_id, redirect_uri, challenge, expires_at)
         values ('waiting', 'app', ?, 'https://example.com/cb', 'x', 9e15)`,
      )
      .run(laptop.user)
    expect((await call(env, '/v1/account/undo/undo', { method: 'POST' })).status).toBe(200)
    expect(laptop.socket.closedWith?.code).toBe(1008)
    expect(env.db.prepare('select code_hash from oauth_codes').all()).toEqual([])
  })
  test('stays ended when a socket of the ended session got in just after and says hello', async () => {
    const laptop = await computer(env, running, 'after@example.com', 'Laptop')
    const desktop = await computer(env, running, 'after@example.com', 'Desktop')
    await call(env, `/v1/sessions/${laptop.session}`, { method: 'DELETE', token: desktop.token })
    const { hub: made } = running.of(laptop.user)
    const late = connect(made, { device: laptop.id, who: laptop.user, session: laptop.login })
    await send(made, late, {
      t: 'hello',
      device: laptop.id,
      name: 'Laptop',
      platform: 'windows',
      app: '1.0.0',
    })
    expect(late.closedWith?.code).toBe(1008)
    expect(env.db.prepare('select revoked_at is not null as ended from devices where id = ?').get(laptop.id)).toEqual({
      ended: 1,
    })
  })
  test('is what signing out does to a socket that never said hello', async () => {
    const token = await signIn(env, 'quiet@example.com')
    const user = (await call(env, '/v1/me', { token })).json.user.id
    const socket = connect(running.of(user).hub, { device: 'device-quiet', who: user, session: await sha256(token) })
    await call(env, '/v1/auth/signout', { method: 'POST', token })
    expect(socket.closedWith?.code).toBe(1008)
  })
  test('ends the session and all that hangs on it, or nothing of it', async () => {
    const laptop = await computer(env, running, 'whole@example.com', 'Laptop')
    const desktop = await computer(env, running, 'whole@example.com', 'Desktop')
    env.justBefore(/delete from sessions/, () => {
      throw new Error('the database is away')
    })
    await call(env, `/v1/sessions/${laptop.session}`, { method: 'DELETE', token: desktop.token })
    expect(laptop.socket.closedWith).toBeNull()
    expect((await call(env, '/v1/me', { token: laptop.token })).status).toBe(200)
    expect(env.db.prepare('select id from devices where revoked_at is not null').all()).toEqual([])
  })
  test('is noticed by the hub itself when nobody said, for an account and for a guest', async () => {
    const laptop = await computer(env, running, 'unsaid@example.com', 'Laptop')
    const desktop = await computer(env, running, 'unsaid@example.com', 'Desktop')
    const guest = running.of('guest-1')
    const watching = connect(guest.hub, { device: 'device-guest', who: 'guest-1', guest: true, session: 'ended' })
    env.db.prepare('delete from sessions where id = ?').run(laptop.session)
    const account = running.of(laptop.user)
    vi.setSystemTime(Date.now() + 100_000)
    for (const socket of [laptop.socket, desktop.socket, watching]) socket.beatAt = new Date()
    await account.hub.alarm()
    await guest.hub.alarm()
    expect(laptop.socket.closedWith?.code).toBe(1008)
    expect(watching.closedWith?.code).toBe(1008)
    expect([laptop.socket, watching].map((one) => one.deserializeAttachment())).toEqual([null, null])
    expect(desktop.socket.closedWith).toBeNull()
  })
  test('is what a guest signing out does, to that one sign-in', async () => {
    const owner = await signIn(env, 'host@example.com')
    const space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })).json.space.id
    const { id: guest, token } = await pastGuest(env, space, 'read')
    const hub = running.of(guest).hub
    const socket = connect(hub, {
      device: 'device-guest',
      who: guest,
      guest: true,
      session: await sha256(token),
    })
    env.db
      .prepare('insert into guest_sessions (token_hash, guest_id, created_at, expires_at) values (?, ?, 1, 9e15)')
      .run(await sha256('another sign-in'), guest)
    const elsewhere = connect(hub, {
      device: 'device-other',
      who: guest,
      guest: true,
      session: await sha256('another sign-in'),
    })
    await call(env, '/v1/auth/signout', { method: 'POST', token })
    expect(socket.closedWith?.code).toBe(1008)
    expect(elsewhere.closedWith).toBe(null)
    const late = connect(hub, {
      device: 'device-late',
      who: guest,
      guest: true,
      session: await sha256(token),
    })
    await send(hub, late, {
      t: 'hello',
      device: 'device-late',
      name: 'Firefox',
      platform: 'web',
      app: '1.0.0',
    })
    expect(late.closedWith?.code).toBe(1008)
  })
})
describe('one session open in two browsers', () => {
  let env: TestEnv
  let running: Hubs
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    at(0)
    env = testEnv()
    running = hubs(env)
    env.HUB = running.HUB
  })
  afterEach(() => vi.useRealTimers())
  test('keeps both hub sockets, each its own device', async () => {
    const laptop = await computer(env, running, 'twice@example.com', 'Laptop')
    const { hub: made } = running.of(laptop.user)
    const other = connect(made, {
      device: 'device-other',
      who: laptop.user,
      session: laptop.login,
    })
    await send(made, other, {
      t: 'hello',
      device: 'device-other',
      name: 'Browser',
      platform: 'web',
      app: '1.0.0',
    })
    expect(laptop.socket.closedWith).toBeNull()
    expect(other.closedWith).toBeNull()
    expect(
      env.db
        .prepare('select id from devices where session_id = ? and revoked_at is null order by id')
        .all(laptop.session),
    ).toEqual([{ id: 'device-laptop' }, { id: 'device-other' }])
  })
  test('keep what a device said while its hello was still being written down', async () => {
    const { socket, user, login } = await computer(env, running, 'idle@example.com', 'Laptop')
    const { hub: made } = running.of(user)
    let idle: Promise<void> | undefined
    env.justBefore(/insert into devices/, () => {
      idle = send(made, socket, { t: 'idle' })
    })
    await send(made, socket, {
      t: 'hello',
      device: 'device-laptop',
      name: 'Laptop',
      platform: 'windows',
      app: '1.0.0',
    })
    await idle
    expect(socket.deserializeAttachment()).toMatchObject({ active: false, hello: true, session: login })
  })
})
