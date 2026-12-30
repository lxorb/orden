import { beforeEach, describe, expect, test } from 'vitest'
import { type PushTarget, sendPush } from '../src/sync-server/src/api'
import { serviceAccount } from './google-fakes'
import { call, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
let token: string
const ZONE = 'Europe/Zurich'
const MINUTE = 60_000
const AT = Date.UTC(2099, 0, 5, 8, 7)
const MESSAGE = { kind: 'chat', id: 'm1', title: 'Ada', body: 'Lunch?', fields: { chat: 'c1' } } as const
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
})
function recorded(reply: () => Response) {
  const asked: { url: string; bearer: string; body: string }[] = []
  const send = ((url: string, init?: RequestInit) => {
    if (url.includes('oauth2')) return Promise.resolve(Response.json({ access_token: 'access', expires_in: 3600 }))
    asked.push({ url, bearer: new Headers(init?.headers).get('authorization') ?? '', body: init?.body as string })
    return Promise.resolve(reply())
  }) as typeof fetch
  return { send, asked }
}
const register = (body: Record<string, string>) =>
  call<{ id: string; error?: string }>(env, '/v2/push/targets', { token, body })
const targets = () => env.db.prepare('select * from push_targets').all() as unknown as PushTarget[]
async function target(kind: 'fcm' | 'apns'): Promise<PushTarget> {
  await register({ kind, token: 'phone-token', app: 'chat' })
  const [one] = targets()
  if (!one) throw new Error('no target')
  return one
}
describe('targets', () => {
  test('a device registers once per token, and takes itself off', async () => {
    const first = await register({ kind: 'fcm', token: 'phone-token', zone: ZONE })
    expect(first.status).toBe(200)
    const again = await register({ kind: 'fcm', token: 'phone-token', zone: 'Asia/Tokyo' })
    expect(again.json.id).toBe(first.json.id)
    expect(targets()).toMatchObject([{ zone: 'Asia/Tokyo' }])
    await call(env, `/v2/push/targets/${first.json.id}`, { method: 'DELETE', token })
    expect(targets()).toEqual([])
  })
  test('refuses what is not a target', async () => {
    expect((await register({ kind: 'pigeon', token: 'x' })).status).toBe(400)
    expect((await register({ kind: 'fcm', token: 't', zone: 'Mars/Olympus' })).status).toBe(400)
    expect((await register({ kind: 'fcm', token: 't', app: 'mail' })).status).toBe(400)
  })
  test('is closed to anybody signed out', async () => {
    expect((await call(env, '/v2/push/targets', { body: { kind: 'fcm', token: 't' } })).status).toBe(401)
  })
})
describe('a push', () => {
  async function apple() {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
    ])) as CryptoKeyPair
    const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
    env.APNS_KEY = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`
    env.APNS_KEY_ID = 'key-id'
    env.APNS_TEAM_ID = 'team-id'
    env.APNS_TOPIC_CHAT = 'so.orden.Chat'
    return target('apns')
  }
  test('goes to Google as data the app decides on, and drops a token Google no longer has', async () => {
    env.FCM_SERVICE_ACCOUNT = await serviceAccount()
    const phone = await target('fcm')
    const took = recorded(() => Response.json({}))
    expect(await sendPush(env, phone, MESSAGE, AT, took.send)).toBe('sent')
    expect(took.asked[0]?.url).toBe('https://fcm.googleapis.com/v1/projects/orden-test/messages:send')
    expect(JSON.parse(took.asked[0]?.body ?? '')).toMatchObject({
      message: { token: 'phone-token', data: { kind: 'chat', id: 'm1', title: 'Ada', body: 'Lunch?', chat: 'c1' } },
    })
    expect(await sendPush(env, phone, MESSAGE, AT, recorded(() => new Response('', { status: 404 })).send)).toBe('gone')
    expect(targets()).toEqual([])
  })
  test('goes to Apple under the category whose buttons the Chat app registers', async () => {
    const phone = await apple()
    const took = recorded(() => new Response(''))
    expect(await sendPush(env, phone, MESSAGE, AT, took.send)).toBe('sent')
    expect(took.asked[0]?.url).toBe('https://api.push.apple.com/3/device/phone-token')
    expect(JSON.parse(took.asked[0]?.body ?? '')).toEqual({
      chat: 'c1',
      id: 'm1',
      aps: { alert: { title: 'Ada', body: 'Lunch?' }, sound: 'default', category: 'orden.chat' },
    })
  })
  test('shows Apple a new token at most every 20 minutes, and none older than an hour', async () => {
    const phone = await apple()
    const seen = new Map<string, number>()
    for (let at = AT; at < AT + 180 * MINUTE; at += MINUTE) {
      const took = recorded(() => new Response(''))
      await Promise.all([1, 2, 3].map(() => sendPush(env, phone, MESSAGE, at, took.send)))
      for (const { bearer } of took.asked) {
        if (!seen.has(bearer)) seen.set(bearer, at)
        const { iat } = JSON.parse(atob(bearer.split('.')[1] ?? '')) as { iat: number }
        expect(at - iat * 1000).toBeGreaterThanOrEqual(0)
        expect(at - iat * 1000).toBeLessThan(60 * MINUTE)
      }
    }
    const changes = [...seen.values()].slice(1)
    expect(changes.length).toBeGreaterThan(1)
    for (const [at, one] of changes.slice(1).entries()) {
      expect(one - (changes[at] ?? 0)).toBeGreaterThan(20 * MINUTE)
    }
  })
  test('of a service with no keys is left alone, and its target kept', async () => {
    const none = recorded(() => new Response(''))
    expect(await sendPush(env, await target('apns'), MESSAGE, AT, none.send)).toBe('off')
    expect(none.asked).toEqual([])
    expect(targets()).toHaveLength(1)
  })
})
test('the automatic reminder is an account setting, of the choices the app offers', async () => {
  const set = (remindBefore: number) =>
    call(env, '/v1/settings', { method: 'PATCH', token, body: { remindBefore } }).then((one) => one.json.settings)
  expect(await set(15)).toMatchObject({ remindBefore: 15 })
  expect(await set(7)).toMatchObject({ remindBefore: 15 })
})
