import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { pushPost } from '../src/sync-server-chats/src/chats/push'
import { google } from './google-fakes'
import { call, type TestEnv, testEnv } from './harness'
import { computer, type Hubs, hubs } from './hub-fakes'

const EMAIL = 'phone@example.com'
let env: TestEnv
let running: Hubs
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(Date.UTC(2026, 8, 30, 12))
  env = testEnv()
  running = hubs(env)
  env.HUB = running.HUB
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
async function rung({ user }: { user: string }): Promise<string[]> {
  const phones = await google(env)
  vi.stubGlobal('fetch', phones.send)
  const logged = { kind: 'post', id: 'e1', message: 'm1', body: 'Hi', author: 'user:ada', seq: 1, at: 1 } as const
  await pushPost(
    env,
    {
      chat: 'c1',
      space: 's1',
      logged,
      named: [`user:${user}`],
      everyone: false,
      answered: null,
      reachers: [{ id: user, guest: false }],
      waited: user,
      openOn: () => [],
    },
    Date.now(),
  )
  return phones.tokens().sort()
}
async function setUp() {
  const phone = await computer(env, running, EMAIL, 'Phone')
  const laptop = await computer(env, running, EMAIL, 'Laptop')
  for (const [one, name] of [
    [phone, 'lost-phone-token'],
    [laptop, 'laptop-token'],
  ] as const) {
    const registered = await call(env, '/v2/push/targets', {
      token: one.token,
      body: { kind: 'fcm', token: name, app: 'chat', device: one.id },
    })
    expect(registered.status).toBe(200)
  }
  return { phone, laptop }
}
function targets(): string[] {
  return (env.db.prepare('select token from push_targets order by token').all() as { token: string }[]).map(
    (one) => one.token,
  )
}
describe('a device no longer signed in', () => {
  test('is pushed to while it is', async () => {
    const { laptop } = await setUp()
    expect(await rung(laptop)).toEqual(['laptop-token', 'lost-phone-token'])
  })
  test('nor once its session is ended from the sessions list', async () => {
    const { phone, laptop } = await setUp()
    await call(env, `/v1/sessions/${phone.session}`, { method: 'DELETE', token: laptop.token })
    expect(targets()).toEqual(['laptop-token'])
    expect(await rung(laptop)).toEqual(['laptop-token'])
  })
  test('nor once every other session is ended', async () => {
    await setUp()
    const desk = await computer(env, running, EMAIL, 'Desk')
    await call(env, '/v1/sessions', { method: 'DELETE', token: desk.token })
    expect(targets()).toEqual([])
  })
  test('nor once it signs itself out', async () => {
    const { phone } = await setUp()
    await call(env, '/v1/auth/signout', { method: 'POST', token: phone.token })
    expect(targets()).toEqual(['laptop-token'])
    expect(await rung(phone)).toEqual(['laptop-token'])
  })
  test('nor once its session has run out, whatever row is left', async () => {
    const { phone } = await setUp()
    env.db.prepare('update sessions set expires_at = 1 where token_hash = ?').run(await sha256(phone.token))
    expect(targets()).toContain('lost-phone-token')
    expect(await rung(phone)).toEqual(['laptop-token'])
  })
  test('nor a target registered before targets named their session', async () => {
    const { laptop } = await setUp()
    env.db.exec("update push_targets set session_hash = null where token = 'lost-phone-token'")
    expect(await rung(laptop)).toEqual(['laptop-token'])
  })
})
