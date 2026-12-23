import { expect, test } from 'vitest'
import { aSpace } from './space-field'
import { call } from './harness'
import { MOST_BODY_BYTES, objectBody } from '../src/sync-server/src/api'
import { MAX_NOTE_BYTES } from '../src/sync-server-engine/src/api'

const at = aSpace()
test('a body that is not an object is refused, in the words each kind of route always had', async () => {
  const routes = [
    ['PUT', `/v1/spaces/${at.space}/bookmarks`, 'send an object'],
    ['PUT', `/v1/spaces/${at.space}/excluded`, 'send an object'],
    ['PUT', `/v1/spaces/${at.space}/files`, 'send an object'],
    ['PUT', `/v1/spaces/${at.space}/icons`, 'send an object'],
    ['PATCH', '/v1/settings', 'send an object'],
    ['POST', '/v1/spaces', 'send a JSON object'],
  ] as const
  for (const [method, path, says] of routes) {
    for (const raw of ['[1, 2]', '7', '"name"', 'null', '{']) {
      const answer = await call(at.env, path, { method, token: at.token, raw })
      expect([answer.status, answer.json.error], `${path} ${raw}`).toEqual([400, says])
    }
  }
})
test('a connector token is read-only unless the body says otherwise', async () => {
  const mint = async (sent: object) => await call(at.env, '/v1/mcp/token', { method: 'POST', token: at.token, ...sent })
  const readOnly = async () => (await call(at.env, '/v1/mcp/token', { token: at.token })).json.readOnly
  for (const sent of [{}, { raw: '{' }, { body: { readOnly: true } }]) {
    expect((await mint(sent)).status).toBe(200)
    expect(await readOnly()).toBe(true)
  }
  for (const raw of ['[1, 2]', '7', '"name"', 'null']) {
    const answer = await mint({ raw })
    expect([answer.status, answer.json], raw).toEqual([400, { error: 'send an object' }])
  }
  expect((await mint({ body: { readOnly: 'yes' } })).json.error).toBe('readOnly must be true or false')
  await mint({ body: { readOnly: false } })
  expect(await readOnly()).toBe(false)
})
test('a body that says it is longer than the ceiling is never read', async () => {
  let read = 0
  const of = (length: number) => ({
    req: {
      json: <T>() => {
        read += 1
        return Promise.resolve({ a: 1 } as T)
      },
      header: (name: string) => (name === 'content-length' ? String(length) : undefined),
    },
  })
  expect(await objectBody(of(MOST_BODY_BYTES + 1))).toBeNull()
  expect(read).toBe(0)
  expect(await objectBody(of(MOST_BODY_BYTES))).toEqual({ a: 1 })
  expect(MOST_BODY_BYTES).toBeGreaterThan(MAX_NOTE_BYTES)
})
