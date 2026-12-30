import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import type { EmailSender } from '../src/sync-server/src/types'
import { call, mail, signIn, testEnv, type TestEnv } from './harness'

let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
afterEach(() => vi.restoreAllMocks())
const ask = (email: unknown) => call(env, '/v1/auth/code', { body: { email } })
const verify = (email: string, code: unknown, headers: Record<string, string> = {}) =>
  call(env, '/v1/auth/verify', { body: { email, code }, headers })
const codeIn = (said: string) => /(\d{3}) (\d{3})/.exec(said)?.slice(1).join('') ?? 'no code sent'
const requestCode = async (email: string) => codeIn(await mail(() => ask(email)))
describe('requesting a code', () => {
  test('is taken for any address, says nothing of whether the account exists, and waits before a second one', async () => {
    const fresh = await ask('new@b.dev')
    expect(fresh.status).toBe(200)
    expect(fresh.json.ok).toBe(true)
    await signIn(env, 'known@b.dev')
    const known = await ask('known@b.dev')
    expect(known.status).toBe(200)
    expect(Object.keys(known.json)).toEqual(Object.keys(fresh.json))
    expect((await ask('new@b.dev')).json.resendIn).toBeGreaterThan(0)
  })
  test('clears the codes that ran out as new ones are made', async () => {
    await ask('gone@b.dev')
    env.db.prepare('update login_codes set expires_at = 1').run()
    await ask('live@b.dev')
    expect(env.db.prepare('select email from login_codes').all()).toEqual([{ email: 'live@b.dev' }])
  })
})
describe('a provider that will not take the message', () => {
  function refusing(send: EmailSender['send']): void {
    env = testEnv({ MAIL_FROM: 'Orden <nib@nibeditor.com>', EMAIL: { send } })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
  }
  test('is answered with try again, and costs the address neither its gap nor its hour', async () => {
    let asked = 0
    refusing(() => (++asked > 10 ? Promise.resolve({}) : Promise.reject(new Error('the sender is not answering'))))
    for (let at = 0; at < 10; at++) {
      const response = await ask('a@b.dev')
      expect(response.status).toBe(503)
      expect(response.json.error).toBe('could not send the mail - try again')
      expect(response.headers.get('retry-after')).toBe('5')
    }
    expect((await ask('a@b.dev')).status).toBe(200)
    expect(asked).toBe(11)
  })
  test('keeps the code it issued, so a message that did go still signs them in', async () => {
    let carried = ''
    refusing((message) => {
      carried = String(message.text)
      return Promise.reject(new Error('the answer was lost'))
    })
    await ask('a@b.dev')
    expect((await verify('a@b.dev', codeIn(carried))).status).toBe(200)
  })
})
describe('verifying a code', () => {
  test('makes the account on first use, whatever the case of the address, and signs the same person in later', async () => {
    const first = await verify('new@b.dev', await requestCode('New@B.dev'))
    expect(first.status).toBe(200)
    expect(first.json.user.email).toBe('new@b.dev')
    expect(first.json.token).toMatch(/^[0-9a-f]{64}$/)
    const again = await verify('NEW@b.dev', await requestCode('new@b.dev'))
    expect(again.json.user.id).toBe(first.json.user.id)
    expect(again.json.token).not.toBe(first.json.token)
  })
  test('says of a new account that it owes the setup, until it answered, and never of one made before that was kept', async () => {
    const owes = async () => (await verify('new@b.dev', await requestCode('new@b.dev'))).json
    const { token, user } = await owes()
    expect(user.setupOwed).toBe(true)
    expect((await call(env, '/v1/me', { token })).json.user.setupOwed).toBe(true)
    await call(env, '/v1/settings', { method: 'PATCH', token, body: { setupOwed: false } })
    expect((await owes()).user).not.toHaveProperty('setupOwed')
    env.db.exec("update users set settings = '{}'")
    expect((await owes()).user).not.toHaveProperty('setupOwed')
  })
  test('locks out after five wrong tries, also when they are sent all at once', async () => {
    await requestCode('a@b.dev')
    const answers = await Promise.all(Array.from({ length: 10 }, () => verify('a@b.dev', '000000')))
    expect(answers.filter((one) => one.status === 400)).toHaveLength(5)
    expect(answers.filter((one) => one.status === 429)).toHaveLength(5)
  })
  test('stops at a number of tries for one address, however many codes it was sent', async () => {
    for (let code = 0; code < 3; code++) {
      env.db.exec('delete from login_codes')
      await requestCode('a@b.dev')
      for (let attempt = 0; attempt < 5; attempt++) {
        const wrong = await verify('a@b.dev', '000000', { 'cf-connecting-ip': `203.0.113.${code}` })
        expect(wrong.status).toBe(400)
      }
    }
    env.db.exec('delete from login_codes')
    expect((await verify('a@b.dev', await requestCode('a@b.dev'))).status).toBe(429)
    expect(await signIn(env, 'c@d.dev')).toBeTruthy()
  })
  test('refuses a code that ran out, and one already used', async () => {
    const late = await requestCode('late@b.dev')
    env.db.exec('update login_codes set expires_at = 1')
    expect((await verify('late@b.dev', late)).status).toBe(400)
    const code = await requestCode('a@b.dev')
    expect((await verify('a@b.dev', code)).status).toBe(200)
    expect((await verify('a@b.dev', code)).status).toBe(400)
  })
  test('a code spent by a request alongside gives no second session', async () => {
    const code = await requestCode('a@b.dev')
    env.justBefore(/delete from login_codes where email = \?/, () => env.db.exec('delete from login_codes'))
    const second = await verify('a@b.dev', code)
    expect(second.status).toBe(400)
    expect(second.json.token).toBeUndefined()
  })
  test('two devices signing up together make one account, and no second space called Notes', async () => {
    const code = await requestCode('both@b.dev')
    env.justBefore(/insert into users/, () => {
      env.db.prepare("insert into users (id, email, created_at) values ('the-other-one', 'both@b.dev', 1)").run()
    })
    expect((await verify('both@b.dev', code)).json.user.id).toBe('the-other-one')
    expect(env.db.prepare('select id from users').all()).toEqual([{ id: 'the-other-one' }])
    expect(env.db.prepare("select id from spaces where name = 'Notes'").all()).toEqual([])
  })
})
test('a body that is not what it should be is refused', async () => {
  const token = await signIn(env, 'a@b.dev')
  const text = (raw: string) => ({ raw, headers: { 'content-type': 'application/json' } })
  for (const email of ['not-an-email', 12, { at: 'b.dev' }]) expect((await ask(email)).status).toBe(400)
  for (const body of [[], null]) expect((await call(env, '/v1/auth/code', { body })).status).toBe(400)
  const notJson = await call(env, '/v1/auth/code', text('not json'))
  expect(notJson.status).toBe(400)
  expect(notJson.json.error).toBe('send a JSON object')
  const number = await verify('a@b.dev', 123456)
  expect(number.status).toBe(400)
  expect(number.json.error).toContain('must be text')
  for (const wrong of [{ body: { name: 5 } }, { body: { name: 'x'.repeat(61) } }, text('{')]) {
    expect((await call(env, '/v1/me', { method: 'PATCH', token, ...wrong })).status).toBe(400)
  }
})
describe('sessions', () => {
  test('a token opens the account, whatever the case of the scheme, and nothing else does', async () => {
    const token = await signIn(env, 'a@b.dev')
    const me = async (authorization?: string) =>
      (await call(env, '/v1/me', { headers: authorization === undefined ? {} : { authorization } })).status
    for (const scheme of ['Bearer', 'bearer', 'BeArEr']) expect(await me(`${scheme} ${token}`), scheme).toBe(200)
    for (const header of [undefined, `Bearer ${'f'.repeat(64)}`, token, `Basic ${token}`, 'Bearer', 'Bearer ']) {
      expect(await me(header), header).toBe(401)
    }
    expect((await call(env, '/v1/me', { method: 'PATCH', body: { name: 'Ada' } })).status).toBe(401)
  })
  test('signing out ends the session, and reads the scheme the same way', async () => {
    const token = await signIn(env, 'a@b.dev')
    await call(env, '/v1/auth/signout', { method: 'POST', headers: { authorization: `bearer ${token}` } })
    expect((await call(env, '/v1/me', { token })).status).toBe(401)
  })
  test('ends by its hash alone, which ends no other and signs nobody in', async () => {
    const [left, kept] = [await signIn(env, 'a@b.dev'), await signIn(env, 'a@b.dev')]
    const hash = await sha256(left)
    expect((await call(env, '/v1/me', { token: hash })).status).toBe(401)
    expect((await call(env, `/v1/auth/signout/${left}`, { method: 'POST' })).status).toBe(200)
    expect((await call(env, '/v1/me', { token: left })).status).toBe(200)
    expect((await call(env, `/v1/auth/signout/${hash}`, { method: 'POST' })).json).toEqual({ ok: true })
    expect((await call(env, '/v1/me', { token: left })).status).toBe(401)
    expect((await call(env, '/v1/me', { token: kept })).status).toBe(200)
  })
})
test('only the app itself may call the API from a browser', async () => {
  const allowed = async (origin: string) =>
    (await call(env, '/v1/me', { headers: { origin } })).headers.get('access-control-allow-origin')
  for (const origin of [
    'https://nibeditor.com',
    'https://orden.so',
    'http://localhost:1420',
    'tauri://localhost',
    'http://127.0.0.1:5173',
  ]) {
    expect(await allowed(origin), origin).toBe(origin)
  }
  for (const origin of [
    'https://evil.example',
    'https://nibeditor.com.evil.example',
    'https://orden.so.evil.example',
    'http://localhost.evil.example',
    'https://www.nibeditor.com',
    'https://www.orden.so',
    'http://orden.so',
    'null',
  ]) {
    expect(await allowed(origin), origin).toBeNull()
  }
})
test('a display name starts empty, is cleaned, comes back on the next sign-in, and an empty one clears it', async () => {
  const token = await signIn(env, 'a@b.dev')
  const named = async (name: string) =>
    (await call(env, '/v1/me', { method: 'PATCH', token, body: { name } })).json.user.name
  expect((await call(env, '/v1/me', { token })).json.user.name).toBeNull()
  expect(await named('  Ada\u0000   Love\u001blace\u007f ')).toBe('Ada Lovelace')
  const again = await verify('a@b.dev', await requestCode('a@b.dev'))
  expect(again.json.user.name).toBe('Ada Lovelace')
  expect(await named('\u0001 \u0002')).toBeNull()
})
