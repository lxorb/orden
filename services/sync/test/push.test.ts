import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { MOST_TRIES, sendDue, TRY_AGAIN_AFTER } from '../src/sync-server/src/push/reminders'
import { forgetAccess } from '../src/sync-server/src/push/fcm'
import { call, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
let token: string
let space: string
const ZONE = 'Europe/Zurich'
const AT = Date.UTC(2099, 0, 5, 8)
beforeEach(async () => {
  env = testEnv()
  forgetAccess()
  token = await signIn(env, 'a@b.dev')
  const created = await call(env, '/v1/spaces', { token, body: { name: 'Work' } })
  space = (created.json as { space: { id: string } }).space.id
})
afterEach(() => env.close())
function recorded(...replies: ((url: string) => Response)[]) {
  const asked: { url: string; init: RequestInit | undefined }[] = []
  const send = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : input.toString()
    asked.push({ url, init })
    const reply = replies.shift()
    return Promise.resolve(reply ? reply(url) : new Response('no reply recorded', { status: 500 }))
  }) as typeof fetch
  return { send, asked }
}
function register(body: Record<string, string>) {
  return call<{ id: string; error?: string }>(env, '/v2/push/targets', { token, body })
}
function remind(at: number, title = 'Call the bank', id = 'r1') {
  const user = (env.db.prepare('select user_id from spaces where id = ?').get(space) as { user_id: string }).user_id
  env.db
    .prepare(
      `insert into push_reminders
         (note_id, id, user_id, space_id, at, title, body, path, hash, line, sent_at, tries, retry_at)
       values (?, ?, ?, ?, ?, ?, '', 'todo', 'h', 0, null, 0, null)`,
    )
    .run(`inbox:${user}`, id, user, space, at, title)
}
function kept() {
  return env.db.prepare('select id, at, title, body, sent_at from push_reminders').all() as {
    id: string
    at: number
    title: string
    body: string
    sent_at: number | null
  }[]
}
describe('targets', () => {
  test('a device registers once per token, and takes itself off', async () => {
    const first = await register({ kind: 'fcm', token: 'phone-token', zone: ZONE })
    expect(first.status).toBe(200)
    const again = await register({ kind: 'fcm', token: 'phone-token', zone: 'Asia/Tokyo' })
    expect(again.json.id).toBe(first.json.id)
    expect(env.db.prepare('select zone from push_targets').all()).toEqual([{ zone: 'Asia/Tokyo' }])
    await call(env, `/v2/push/targets/${first.json.id}`, { method: 'DELETE', token })
    expect(env.db.prepare('select id from push_targets').all()).toEqual([])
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
describe('sending', () => {
  async function serviceAccount() {
    const pair = (await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    )) as CryptoKeyPair
    const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
    const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`
    return JSON.stringify({ client_email: 'orden@x.iam', private_key: pem, project_id: 'orden-test' })
  }
  test('a due reminder goes to a phone once, as data the app decides on', async () => {
    env.FCM_SERVICE_ACCOUNT = await serviceAccount()
    await register({ kind: 'fcm', token: 'phone-token', zone: ZONE })
    remind(AT)
    const fcm = recorded(
      () => Response.json({ access_token: 'access', expires_in: 3600 }),
      () => Response.json({ name: 'projects/orden-test/messages/1' }),
    )
    expect(await sendDue(env, AT - 60_000, fcm.send)).toBe(0)
    expect(await sendDue(env, AT, fcm.send)).toBe(1)
    expect(fcm.asked.map((one) => one.url)).toEqual([
      'https://oauth2.googleapis.com/token',
      'https://fcm.googleapis.com/v1/projects/orden-test/messages:send',
    ])
    const sent = JSON.parse(fcm.asked[1]?.init?.body as string) as {
      message: { token: string; data: Record<string, string> }
    }
    expect(sent.message.token).toBe('phone-token')
    expect(sent.message.data).toMatchObject({
      kind: 'reminder',
      title: 'Call the bank',
      path: 'todo',
    })
    expect(sent.message.data.id).toBe(kept()[0]?.id)
    expect(await sendDue(env, AT + 60_000, fcm.send)).toBe(0)
    expect(kept().filter((one) => one.sent_at !== null)).toHaveLength(1)
  })
  test('a token its service no longer has is dropped', async () => {
    env.FCM_SERVICE_ACCOUNT = await serviceAccount()
    await register({ kind: 'fcm', token: 'phone-token', zone: ZONE })
    remind(AT)
    const gone = recorded(
      () => Response.json({ access_token: 'access', expires_in: 3600 }),
      () => new Response('', { status: 404 }),
    )
    await sendDue(env, AT, gone.send)
    expect(env.db.prepare('select id from push_targets').all()).toEqual([])
  })
  test('a service with no keys is left alone, and its target kept', async () => {
    await register({ kind: 'apns', token: 'iphone-token', zone: ZONE })
    remind(AT)
    const none = recorded()
    expect(await sendDue(env, AT, none.send)).toBe(0)
    expect(none.asked).toEqual([])
    expect(env.db.prepare('select kind from push_targets').all()).toEqual([{ kind: 'apns' }])
  })
  test('a due reminder goes to an iPhone under the category whose buttons the app registers', async () => {
    const pair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
      'sign',
    ])) as CryptoKeyPair
    const der = new Uint8Array((await crypto.subtle.exportKey('pkcs8', pair.privateKey)) as ArrayBuffer)
    env.APNS_KEY = `-----BEGIN PRIVATE KEY-----\n${btoa(String.fromCharCode(...der))}\n-----END PRIVATE KEY-----\n`
    env.APNS_KEY_ID = 'key-id'
    env.APNS_TEAM_ID = 'team-id'
    env.APNS_TOPIC = 'so.orden.Orden'
    await register({ kind: 'apns', token: 'iphone-token', zone: ZONE })
    remind(AT)
    const apple = recorded(() => new Response('', { status: 200 }))
    expect(await sendDue(env, AT, apple.send)).toBe(1)
    expect(apple.asked[0]?.url).toBe('https://api.push.apple.com/3/device/iphone-token')
    const sent = JSON.parse(apple.asked[0]?.init?.body as string) as { aps: { category: string } }
    expect(sent.aps.category).toBe('orden.reminder')
  })
  describe('a push no service took', () => {
    const OK = () => Response.json({ name: 'projects/orden-test/messages/1' })
    const DOWN = () => new Response('down', { status: 503 })
    const TOKEN = () => Response.json({ access_token: 'access', expires_in: 3600 })
    const MINUTE = 60_000
    function service(reply: () => Response) {
      const ids: string[] = []
      const send = ((input: string, init?: RequestInit) => {
        if (input.includes('oauth2')) return Promise.resolve(TOKEN())
        const body = JSON.parse(init?.body as string) as { message: { data: { id: string } } }
        ids.push(body.message.data.id)
        return Promise.resolve(reply())
      }) as typeof fetch
      return { ids, send }
    }
    async function due() {
      env.FCM_SERVICE_ACCOUNT = await serviceAccount()
      await register({ kind: 'fcm', token: 'phone-token', zone: ZONE })
      remind(AT)
    }
    test('is tried again after a wait, and rings once', async () => {
      await due()
      const down = service(DOWN)
      expect(await sendDue(env, AT, down.send)).toBe(0)
      expect(kept()).toMatchObject([{ sent_at: null }])
      expect(await sendDue(env, AT + MINUTE, down.send)).toBe(0)
      expect(down.ids).toHaveLength(1)
      const back = service(OK)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER, back.send)).toBe(1)
      expect(back.ids).toHaveLength(1)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER + MINUTE, back.send)).toBe(0)
      expect(back.ids).toHaveLength(1)
    })
    test.each([
      ['too many requests', 429, true],
      ['unavailable', 503, true],
      ['an error it may have taken the message before', 500, false],
      ['a gateway that may have got it there', 502, false],
      ['a refusal of the sender', 403, false],
    ])('is tried again only where it did not take it: %s', async (_, status, again) => {
      await due()
      const first = service(() => new Response('no', { status }))
      await sendDue(env, AT, first.send)
      const later = service(OK)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER, later.send)).toBe(again ? 1 : 0)
    })
    test('and where the service could not be reached', async () => {
      await due()
      const unreachable = ((input: string) =>
        input.includes('oauth2')
          ? Promise.resolve(TOKEN())
          : Promise.reject(new Error('connection reset'))) as typeof fetch
      await sendDue(env, AT, unreachable)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER, service(OK).send)).toBe(1)
    })
    test('is not tried again where another device of the account took it', async () => {
      await due()
      await register({ kind: 'fcm', token: 'other-phone', zone: ZONE })
      const replies = [OK, DOWN]
      const half = service(() => (replies.shift() ?? OK)())
      expect(await sendDue(env, AT, half.send)).toBe(1)
      expect(half.ids).toHaveLength(2)
      const after = service(OK)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER, after.send)).toBe(0)
      expect(after.ids).toEqual([])
    })
    test('nor where a device beside it may have taken it', async () => {
      await due()
      await register({ kind: 'fcm', token: 'other-phone', zone: ZONE })
      const replies = [() => new Response('no', { status: 500 }), DOWN]
      await sendDue(env, AT, service(() => (replies.shift() ?? OK)()).send)
      expect(await sendDue(env, AT + TRY_AGAIN_AFTER, service(OK).send)).toBe(0)
    })
    test('stops being tried once it is too late to be worth ringing', async () => {
      await due()
      const down = service(DOWN)
      for (let minute = 0; minute <= 180; minute++) {
        await sendDue(env, AT + minute * MINUTE, down.send)
      }
      expect(down.ids).toHaveLength(MOST_TRIES)
      expect(kept()[0]?.sent_at).not.toBeNull()
    })
    test('is not tried again where a service has no keys', async () => {
      await register({ kind: 'apns', token: 'iphone-token', zone: ZONE })
      remind(AT)
      expect(await sendDue(env, AT, recorded().send)).toBe(0)
      expect(kept()[0]?.sent_at).toBe(AT)
    })
    test('holds up no reminder due, and the tries of a whole minute stay bounded', async () => {
      await due()
      const row = env.db.prepare('select note_id, user_id, space_id from push_reminders').get() as {
        note_id: string
        user_id: string
        space_id: string
      }
      env.db.prepare('delete from push_reminders').run()
      const insert = env.db.prepare(
        `insert into push_reminders
           (note_id, id, user_id, space_id, at, title, body, path, hash, line, sent_at)
         values (?, ?, ?, ?, ?, 'Due', 'Plan', 'Plan.md', 'h', 0, null)`,
      )
      for (let one = 0; one < 250; one++) {
        insert.run(row.note_id, `due-${one}`, row.user_id, row.space_id, AT)
      }
      const down = service(DOWN)
      await sendDue(env, AT, down.send)
      expect(down.ids).toHaveLength(200)
      await sendDue(env, AT + MINUTE, down.send)
      expect(new Set(down.ids).size).toBe(250)
      expect(down.ids).toHaveLength(250)
      for (let minute = 2; minute <= 180; minute++) {
        await sendDue(env, AT + minute * MINUTE, down.send)
      }
      expect(down.ids).toHaveLength(250 * MOST_TRIES)
    })
  })
})
test('the automatic reminder is an account setting, of the choices the app offers', async () => {
  const set = await call(env, '/v1/settings', {
    method: 'PATCH',
    token,
    body: { remindBefore: 15 },
  })
  expect(set.status).toBe(200)
  const wrong = await call(env, '/v1/settings', {
    method: 'PATCH',
    token,
    body: { remindBefore: 7 },
  })
  expect(wrong.status).toBe(400)
})
