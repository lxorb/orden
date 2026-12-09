import { subprotocol } from '@orden/rooms'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { sha256 } from '../src/sync-server/src/crypto'
import { type Answer, call, signIn, type TestEnv, testEnv, pastGuest } from './harness'

const DEVICE = 'device-laptop'
function shutWith(answer: Answer<unknown>): number | undefined {
  expect(answer.status).toBe(101)
  return answer.shut?.code
}
function doorway(): { HUB: DurableObjectNamespace; asked: { id: string; headers: Headers }[] } {
  const asked: { id: string; headers: Headers }[] = []
  const namespace = {
    idFromName: (name: string) => name,
    get: (id: unknown) => ({
      fetch: (request: Request) => {
        asked.push({ id: String(id), headers: request.headers })
        return Promise.resolve(new Response(null, { status: 200 }))
      },
    }),
  }
  return { HUB: namespace as unknown as DurableObjectNamespace, asked }
}
describe('the hub door', () => {
  let env: TestEnv
  let door: ReturnType<typeof doorway>
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 8, 30, 12))
    door = doorway()
    env = testEnv({ HUB: door.HUB })
  })
  afterEach(() => {
    vi.useRealTimers()
    env.close()
  })
  async function session(email: string): Promise<string> {
    const token = await signIn(env, email)
    vi.setSystemTime(Date.now() + 31_000)
    return token
  }
  const knock = (protocols: string[], upgrade = true, closes = true) =>
    call(env, '/v2/hub', {
      headers: {
        ...(upgrade ? { upgrade: 'websocket' } : {}),
        'sec-websocket-protocol': [...protocols, ...(closes ? ['orden.closes'] : [])].join(', '),
      },
    })
  const userId = (email: string) =>
    (env.db.prepare('select id from users where email = ?').get(email) as { id: string }).id
  test('is a socket and nothing else', async () => {
    expect((await knock([], false)).status).toBe(426)
  })
  test('lets a device in under the new names, and answers in them', async () => {
    const token = await session('a@example.com')
    const answer = await knock([`orden.token.${token}`, `orden.device.${DEVICE}`])
    expect(answer.status).toBe(200)
    expect(answer.headers.get('sec-websocket-protocol')).toBe(`orden.device.${DEVICE}`)
    expect(door.asked[0]?.headers.get('x-orden-device')).toBe(DEVICE)
  })
  test('takes no name from before the rename', async () => {
    const token = await session('a@example.com')
    expect(shutWith(await knock([`nib.token.${token}`, `nib.device.${DEVICE}`]))).toBe(4401)
    expect(shutWith(await knock([`orden.token.${token}`, `nib.device.${DEVICE}`]))).toBe(4400)
    expect(door.asked).toEqual([])
  })
  test('lets an account in to its own hub, as the device it names', async () => {
    const token = await session('a@example.com')
    const answer = await knock([subprotocol(token), `orden.device.${DEVICE}`])
    expect(answer.status).toBe(200)
    expect(answer.headers.get('sec-websocket-protocol')).toBe(`orden.device.${DEVICE}`)
    const [asked] = door.asked
    expect(asked?.id).toBe(userId('a@example.com'))
    expect(asked?.headers.get('x-orden-hub')).toBe('join')
    expect(asked?.headers.get('x-orden-device')).toBe(DEVICE)
    expect(asked?.headers.get('x-orden-who')).toBe(userId('a@example.com'))
    expect(asked?.headers.get('x-orden-guest')).toBe('no')
    expect(asked?.headers.get('x-orden-session')).toBe(
      (
        env.db.prepare('select id from sessions where user_id = ?').get(userId('a@example.com')) as {
          id: string
        }
      ).id,
    )
  })
  test('turns away a socket with no session, or a program’s token, on a socket that says to sign in', async () => {
    const nobody = await knock([subprotocol('nope'), `orden.device.${DEVICE}`])
    expect(nobody.status).toBe(101)
    expect(nobody.shut).toEqual({ code: 4401, reason: 'sign in first', said: [] })
    expect(nobody.headers.get('sec-websocket-protocol')).toBe(`orden.device.${DEVICE}`)
    const token = await session('a@example.com')
    const minted = await call<{ token: string }>(env, '/v1/mcp/token', {
      token,
      body: { readOnly: false },
    })
    const program = await knock([subprotocol(minted.json.token), `orden.device.${DEVICE}`])
    expect(shutWith(program)).toBe(4401)
    expect(door.asked).toEqual([])
  })
  test('wants the device named', async () => {
    const token = await session('a@example.com')
    const nameless = await knock([subprotocol(token)])
    expect(shutWith(nameless)).toBe(4400)
    expect(nameless.headers.get('sec-websocket-protocol')).toBe(subprotocol(token))
    expect(shutWith(await knock([subprotocol(token), 'orden.device.no/slash']))).toBe(4400)
  })
  test('keeps a device to the account and the session it said hello with', async () => {
    const first = await session('a@example.com')
    const other = await session('b@example.com')
    env.db
      .prepare(
        `insert into devices (id, user_id, session_id, name, platform, created_at)
         select ?, user_id, id, 'Laptop', 'windows', 1 from sessions where user_id = ?`,
      )
      .run(DEVICE, userId('a@example.com'))
    const theirs = await knock([subprotocol(other), `orden.device.${DEVICE}`])
    expect(shutWith(theirs)).toBe(4403)
    const again = await session('a@example.com')
    expect(shutWith(await knock([subprotocol(again), `orden.device.${DEVICE}`]))).toBe(4409)
    expect((await knock([subprotocol(other), `orden.device.${DEVICE}`], true, false)).status).toBe(403)
    expect((await knock([subprotocol(again), `orden.device.${DEVICE}`], true, false)).status).toBe(409)
    expect((await knock([subprotocol(again)], true, false)).status).toBe(400)
    expect(shutWith(await knock([subprotocol('nope'), `orden.device.${DEVICE}`], true, false))).toBe(4401)
    expect((await knock([subprotocol(first), `orden.device.${DEVICE}`])).status).toBe(200)
  })
  test('lets a device bind to its next session once the last one has ended', async () => {
    const first = await session('a@example.com')
    env.db
      .prepare(
        `insert into devices (id, user_id, session_id, name, platform, created_at)
         select ?, user_id, id, 'Laptop', 'windows', 1 from sessions where user_id = ?`,
      )
      .run(DEVICE, userId('a@example.com'))
    await call(env, '/v1/auth/signout', { method: 'POST', token: first })
    const next = await session('a@example.com')
    expect((await knock([subprotocol(next), `orden.device.${DEVICE}`])).status).toBe(200)
  })
  test('lets a guest in to a hub of its own', async () => {
    const owner = await session('owner@example.com')
    const space = (await call(env, '/v1/spaces', { token: owner, body: { name: 'Shared' } })).json.space.id
    const { token: guest, id } = await pastGuest(env, space, 'read')
    const answer = await knock([subprotocol(guest), `orden.device.${DEVICE}`])
    expect(answer.status).toBe(200)
    const asked = door.asked.at(-1)
    expect(asked?.headers.get('x-orden-guest')).toBe('yes')
    expect(asked?.headers.get('x-orden-session')).toBe(await sha256(guest))
    expect(asked?.id).toBe(id)
    expect(asked?.id).not.toBe(userId('owner@example.com'))
  })
  test('says to come back when there is no hub to reach', async () => {
    delete env.HUB
    const token = await session('a@example.com')
    const answer = await knock([subprotocol(token), `orden.device.${DEVICE}`])
    expect(answer.status).toBe(503)
    expect(answer.headers.get('retry-after')).toBe('1')
  })
})
