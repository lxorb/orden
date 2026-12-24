import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { type TestEnv, testEnv } from '../../sync-server/test/fakes'
import { accountById, presentUser, requireWhoever, sendCode, sessionFor, signingIn, verifyCode } from '../src/auth'

let env: TestEnv
beforeEach(() => {
  env = testEnv()
})
afterEach(() => {
  env.close()
  vi.restoreAllMocks()
})
async function codeSentTo(address: string): Promise<string> {
  const logged: string[] = []
  const spy = vi.spyOn(console, 'log').mockImplementation((message) => {
    logged.push(String(message))
  })
  const sent = await sendCode(env, address)
  spy.mockRestore()
  expect(sent).toMatchObject({ ok: true })
  const code = /(\d{3}) (\d{3})/.exec(logged.join('\n'))
  if (!code) throw new Error(`no code was sent:\n${logged.join('\n')}`)
  return `${code[1]}${code[2]}`
}
async function verified(address: string) {
  const right = await verifyCode(env, address, await codeSentTo(address))
  if ('error' in right) throw new Error(right.error)
  return right
}
describe('signing in with a code', () => {
  test('a mailed code opens the account once, and a wrong or spent code is refused', async () => {
    const code = await codeSentTo('a@b.dev')
    const wrong = await verifyCode(env, 'a@b.dev', code === '000000' ? '000001' : '000000')
    expect(wrong).toMatchObject({ status: 400 })
    const right = await verifyCode(env, 'a@b.dev', code)
    if ('error' in right) throw new Error(right.error)
    expect(right.user.email).toBe('a@b.dev')
    expect(await accountById(env, right.user.id)).toMatchObject({ email: 'a@b.dev' })
    expect(await sessionFor(env, right.user, right.code)).not.toBeNull()
    expect(await sessionFor(env, right.user, right.code)).toBeNull()
    expect(await verifyCode(env, 'a@b.dev', code)).toMatchObject({ status: 400 })
  })
  test('an address that is not an email gets no code', async () => {
    expect(await sendCode(env, 'nobody')).toMatchObject({ status: 400 })
  })
  test('asking twice straight away sends nothing new and says when to ask again', async () => {
    await codeSentTo('again@b.dev')
    const again = await sendCode(env, 'again@b.dev')
    expect(again).toMatchObject({ ok: true })
    if (!('ok' in again)) throw new Error('refused')
    expect(again.resendIn).toBeGreaterThan(0)
  })
})
describe('sessions', () => {
  test('a session token names its user, and anything else is nobody', async () => {
    const { user, code } = await verified('c@b.dev')
    const session = await sessionFor(env, user, code, 'laptop')
    if (!session) throw new Error('no session was made')
    expect(session.user).toMatchObject(presentUser(user))
    expect(session.user).not.toHaveProperty('created_at')
    const who = await requireWhoever(env, `Bearer ${session.token}`)
    expect(who).toEqual({ kind: 'user', user })
    expect(await requireWhoever(env, undefined)).toBeNull()
    expect(await requireWhoever(env, 'Bearer not-a-token')).toBeNull()
    expect(await requireWhoever(env, session.token)).toBeNull()
  })
  test('signing in with the same address twice is the same account', async () => {
    const first = await signingIn(env, 'd@b.dev')
    const second = await signingIn(env, 'd@b.dev')
    expect(second.id).toBe(first.id)
  })
})
