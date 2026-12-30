import { beforeEach, describe, expect, test } from 'vitest'
import server from '../src'
import { signIn, testEnv, type TestEnv } from './harness'

const SOCKETS = ['/rooms/n1', '/v2/hub', '/v2/chats/c1/socket', '/v2/online/t1/socket']

describe('an app older than the floor', () => {
  let env: TestEnv
  let token: string
  beforeEach(async () => {
    env = testEnv()
    token = await signIn(env, 'a@example.com')
  })
  const asks = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
    server.fetch(new Request(`https://orden.so${path}`, { method, headers }), env)
  const signedIn = (app?: string) => ({
    authorization: `Bearer ${token}`,
    ...(app === undefined ? {} : { 'x-orden-app': app }),
  })
  test.each([undefined, '0.23.4', '0.24.0', '0.24.1-9', 'nonsense'])(
    'is answered alike everywhere: %s',
    async (app) => {
      for (const path of ['/v1/me', '/v1/spaces', '/v2/spaces', '/v2/nothing-like-it']) {
        const answer = await asks(path, { ...signedIn(app), origin: 'https://app.orden.so' })
        expect([path, answer.status]).toEqual([path, 503])
        expect(answer.headers.get('access-control-allow-origin')).toBe('https://app.orden.so')
        expect(await answer.json()).toEqual({ error: expect.stringContaining('Update Orden') as string })
      }
    },
  )
  test('cannot sign in, and is not signed out', async () => {
    expect((await asks('/v1/auth/code', {}, 'POST')).status).toBe(503)
    for (const path of SOCKETS)
      for (const said of ['orden.token.', 'nib.token.'])
        expect((await asks(path, { upgrade: 'websocket', 'sec-websocket-protocol': `${said}${token}` })).status).toBe(
          503,
        )
    expect((await asks('/v1/me', signedIn('0.24.1'))).status).toBe(200)
  })
  test.each(['0.24.1', '0.24.2-7', '0.25.0', '99.0.0'])('is not %s', async (app) => {
    expect((await asks('/v1/me', signedIn(app))).status).toBe(200)
    for (const path of SOCKETS) {
      const offered = `orden.token.none, orden.app.${app}`
      const answer = await asks(path, { upgrade: 'websocket', 'sec-websocket-protocol': offered })
      expect(answer.status).not.toBe(503)
    }
  })
  test('is not 0.24.1, which reads the order of a space and puts it back', async () => {
    const as = { ...signedIn('0.24.1'), 'content-type': 'application/json' }
    const ask = async (method: string, path: string, body?: object) => {
      const sent = body && { body: JSON.stringify(body) }
      return server.fetch(new Request(`https://orden.so/v1/spaces${path}`, { method, headers: as, ...sent }), env)
    }
    const made = await (await ask('POST', '', { name: 'Notes' })).json<{ space: { id: string } }>()
    const setup = async () => (await ask('GET', `/${made.space.id}/setup`)).json<{ sort: string }>()
    expect((await setup()).sort).toBe('name')
    expect((await ask('PUT', `/${made.space.id}/sort`, { sort: 'manual' })).status).toBe(200)
    expect((await setup()).sort).toBe('manual')
  })
  test('is told apart from a program, a visitor and a preflight', async () => {
    expect((await asks('/v2/spaces', { authorization: 'Bearer orden_abc' })).status).toBe(401)
    expect((await asks('/v1/pass-link/none')).status).not.toBe(503)
    const asked = { origin: 'https://app.orden.so', 'access-control-request-method': 'GET' }
    expect((await asks('/v1/me', asked, 'OPTIONS')).status).toBe(204)
  })
})
