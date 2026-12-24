import { afterEach, beforeEach, describe, expect, type MockInstance, test, vi } from 'vitest'
import { A_DAY, type Env, nextTry, sendLetters } from '../src/sync-server/src/api'
import { sweepLeaving } from '../src/sync-server-accounts/src/api'
import { call, invitation, type JoinView, signIn, type TestEnv, testEnv } from './harness'

type Mail = Parameters<NonNullable<Env['EMAIL']>['send']>[0]
const ANN = 'ann@example.com'
const WORK = 'ann@work.example'
let env: TestEnv
let token: string
let mails: Mail[]
let failing: number
let said: MockInstance<typeof console.error>
const letters = () => mails.filter((one) => !one.text?.includes('code') || one.subject.includes('shared'))
const owed = () => env.db.prepare("select count(*) as n from cached where scope = 'letter'").get()
const post = (path: string, body: object = {}) => call(env, path, { token, method: 'POST', body })
const codeIn = (mail: Mail | undefined): string => /\d{3} \d{3}/.exec(mail?.text ?? '')?.[0].replace(' ', '') ?? ''
const undoIn = (mail: Mail | undefined): string => /\/v1\/account\/undo\/[a-f0-9]+/.exec(mail?.text ?? '')?.[0] ?? ''
async function invitedBea(): Promise<string> {
  const space = (await post('/v1/spaces', { name: 'Plans' })).json.space.id
  failing = 2
  await expect(invitation(env, token, space, 'bea@example.com')).rejects.toThrow('no invitation was sent')
  return space
}
async function leaving(): Promise<void> {
  await post('/v1/account/delete/code')
  const verify = { token, body: { code: codeIn(mails.at(-1)) } }
  const { ticket } = (await call<{ ticket: string }>(env, '/v1/account/delete/verify', verify)).json
  failing = 1
  expect((await call(env, '/v1/account', { token, method: 'DELETE', body: { ticket } })).status).toBe(200)
  expect(owed()).toEqual({ n: 1 })
  mails = []
}
async function later(tries: number): Promise<void> {
  let at = Date.now()
  for (let one = 0; one < tries; one++) {
    at = nextTry(at, one)
    await sendLetters(env, at)
  }
}
async function addressTo(email: string): Promise<void> {
  failing = 0
  await call(env, '/v1/account/addresses/code', { token, body: { email } })
  failing = 2
  const body = { email, code: codeIn(mails.at(-1)), as: 'primary' }
  expect((await call(env, '/v1/account/addresses', { token, body })).status).toBe(200)
}
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, ANN)
  mails = []
  failing = 0
  env.MAIL_FROM = 'Orden <orden@example.com>'
  env.EMAIL = {
    send(mail) {
      if (failing-- > 0) return Promise.reject(new Error('no mail today'))
      mails.push(mail)
      return Promise.resolve({})
    },
  }
  said = vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.useRealTimers()
  said.mockRestore()
  env.close()
})
describe('a letter Orden owes', () => {
  test('is sent once the mail service answers again, and once only', async () => {
    await addressTo(WORK)
    expect(letters()).toEqual([])
    await sendLetters(env, Date.now())
    expect(owed()).toEqual({ n: 1 })
    await later(4)
    expect(letters().map((one) => one.to)).toEqual([ANN])
    expect(owed()).toEqual({ n: 0 })
    expect((await call(env, undoIn(letters()[0]), { method: 'POST' })).status).toBe(200)
  })
  test('is sent by one run, however long the mail service takes over the letters before it', async () => {
    await invitedBea()
    await addressTo(WORK)
    failing = 0
    const start = nextTry(Date.now(), 1)
    vi.useFakeTimers({ toFake: ['Date'], now: start })
    env.EMAIL = {
      async send(mail) {
        const first = !letters().length
        mails.push(mail)
        vi.setSystemTime(Date.now() + 6 * 60_000)
        if (!first) await sendLetters(env, Date.now() - 60_000)
        return {}
      },
    }
    await sendLetters(env, start)
    expect(
      letters()
        .map((one) => one.to)
        .sort(),
    ).toEqual([ANN, 'bea@example.com'])
  })
  test('that went out twice, as its answer was lost, brings two links back of which one use ends both', async () => {
    await addressTo(WORK)
    env.EMAIL = {
      send(mail) {
        mails.push(mail)
        return letters().length === 1 ? Promise.reject(new Error('the answer was lost')) : Promise.resolve({})
      },
    }
    await later(4)
    const [first = '', second = ''] = letters().map(undoIn)
    expect((await call(env, second)).status).toBe(200)
    expect((await call(env, first, { method: 'POST' })).status).toBe(200)
    expect((await call(env, second)).status).toBe(404)
  })
  test('keeps no link that works while it waits', async () => {
    await invitedBea()
    await addressTo(WORK)
    const waiting = env.db.prepare("select value from cached where scope = 'letter'").all() as { value: string }[]
    expect(waiting).toHaveLength(2)
    for (const word of waiting.flatMap(({ value }) => value.match(/[a-f0-9]{64}/g) ?? [])) {
      expect((await call(env, `/v1/join/${word}`)).status).toBe(404)
      expect((await call(env, `/v1/account/undo/${word}`)).status).toBe(404)
    }
  })
  test('is sent by the next run when the server stops before sending it', async () => {
    const prepare = env.DB.prepare.bind(env.DB)
    env.DB.prepare = (sql) => {
      if (sql.startsWith('update cached')) throw new Error('stopped')
      return prepare(sql)
    }
    await addressTo(WORK)
    env.DB.prepare = prepare
    failing = 0
    expect(letters()).toEqual([])
    await Promise.all([sendLetters(env, Date.now()), sendLetters(env, Date.now())])
    expect(letters().map((one) => one.to)).toEqual([ANN])
  })
  test('is owed for each change, also when the address is changed back at once', async () => {
    await addressTo(WORK)
    failing = 0
    await addressTo(ANN)
    await later(4)
    expect(
      letters()
        .map((one) => one.to)
        .sort(),
    ).toEqual([ANN, WORK])
  })
  test('brings the link of an invitation that could not be mailed at first', async () => {
    await invitedBea()
    await later(3)
    const link = /\/join\/([a-f0-9]+)/.exec(letters()[0]?.text ?? '')?.[1] ?? ''
    expect((await call<JoinView>(env, `/v1/join/${link}`)).json).toMatchObject({ kind: 'invite', space: 'Plans' })
  })
  test.each<[string, () => Promise<unknown>]>([
    [
      'the invitation was withdrawn',
      async () => {
        const space = await invitedBea()
        await call(env, `/v1/spaces/${space}/share/members/bea@example.com`, { token, method: 'DELETE' })
      },
    ],
    [
      'the space was deleted',
      async () => await call(env, `/v1/spaces/${await invitedBea()}`, { token, method: 'DELETE' }),
    ],
    [
      'the address was put back',
      async () => {
        await addressTo(WORK)
        await later(2)
        const undo = undoIn(letters()[0])
        await addressTo('ann@third.example')
        mails = []
        expect((await call(env, undo, { method: 'POST' })).status).toBe(200)
      },
    ],
    [
      'the person signed in again and the account stays',
      async () => {
        await leaving()
        env.db.exec('update login_codes set sent_at = 0')
        failing = 0
        const { EMAIL } = env
        delete env.EMAIL
        await signIn(env, ANN)
        if (EMAIL) env.EMAIL = EMAIL
      },
    ],
    [
      'the account is gone',
      async () => {
        await leaving()
        failing = 0
        await sweepLeaving(env, Date.now() + 31 * A_DAY)
        expect(letters().map((one) => one.subject)).toEqual(['Your Orden account has been deleted'])
        expect(owed()).toEqual({ n: 0 })
        mails = []
      },
    ],
  ])('is not sent once %s', async (_, ended) => {
    await ended()
    failing = 0
    await later(4)
    expect(letters()).toEqual([])
    expect(owed()).toEqual({ n: 0 })
  })
  test('is given up in the end, and the log says so without the address', async () => {
    await addressTo(WORK)
    failing = 99
    await later(9)
    expect(owed()).toEqual({ n: 0 })
    expect(letters()).toEqual([])
    expect(said.mock.lastCall?.[0]).toContain('given up after 10 tries')
    expect(JSON.stringify(said.mock.calls)).not.toContain('@')
  })
})
