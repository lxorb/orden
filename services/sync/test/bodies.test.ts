import { expect, test } from 'vitest'
import { aSpace } from './space-field'
import { call } from './harness'
import { bytesAtMost, MOST_BODY_BYTES, objectBody } from '../src/sync-server/src/api'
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
test('a body is read no further than the ceiling, whether or not it says how long it is', async () => {
  const piece = new Uint8Array(1024 * 1024)
  let read = 0
  const asked = (headers: Record<string, string>) => {
    const body = new ReadableStream<Uint8Array>({
      pull: (into) => {
        read += piece.length
        into.enqueue(piece)
      },
    })
    return {
      req: { raw: new Request('https://orden.test', { method: 'POST', headers, body, duplex: 'half' } as object) },
    }
  }
  expect(await objectBody(asked({ 'content-length': String(MOST_BODY_BYTES + 1) }))).toBeNull()
  expect(read).toBeLessThanOrEqual(piece.length)
  expect(await objectBody(asked({}))).toBeNull()
  expect(read).toBeLessThanOrEqual(MOST_BODY_BYTES + 3 * piece.length)
  expect(MOST_BODY_BYTES).toBeGreaterThan(MAX_NOTE_BYTES)
})
test('a body takes room for the bytes that arrived', async () => {
  const many = 256 * 1024 * 1024
  const room = [process.memoryUsage().arrayBuffers]
  const body = new ReadableStream<Uint8Array>({
    pull: (into) => {
      room.push(process.memoryUsage().arrayBuffers)
      if (room.length < 5) into.enqueue(new Uint8Array(1))
      else into.close()
    },
  })
  const whole = await bytesAtMost(new Response(body, { headers: { 'content-length': String(many) } }), many)
  expect(whole?.byteLength).toBe(3)
  expect(Math.max(...room) - (room[0] ?? 0)).toBeLessThan(many / 2)
})
test('bytes of any length up to the ceiling arrive whole, however they are cut and whatever length is said', async () => {
  const cut = (sizes: number[], headers = {}) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start: (into) => {
          for (const [at, size] of sizes.entries()) into.enqueue(new Uint8Array(size).fill(at + 1))
          into.close()
        },
      }),
      { headers },
    )
  const whole = [1, 2, 2, 3, 3, 3]
  for (const headers of [{}, { 'content-length': '6' }, { 'content-length': '2' }, { 'content-length': '8' }]) {
    expect([...new Uint8Array((await bytesAtMost(cut([1, 2, 3], headers), 8)) ?? [])]).toEqual(whole)
  }
  const long = [100_000, 1, 200_000]
  for (const headers of [{}, { 'content-length': '300001' }]) {
    expect((await bytesAtMost(cut(long, headers), 1_000_000))?.byteLength).toBe(300_001)
  }
  expect(await bytesAtMost(cut([1, 2, 3]), 5)).toBeNull()
  expect((await bytesAtMost(new Response(null), 5))?.byteLength).toBe(0)
})
