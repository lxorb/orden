import { afterEach, expect, test, vi } from 'vitest'
import { request } from '../src/api'

afterEach(() => vi.unstubAllGlobals())
const TURNING = '\u202EAda\u2069'
const said = { name: TURNING, nicks: { u1: TURNING }, members: [{ name: TURNING, email: 'a@b.c' }], path: TURNING }
const answers = () => vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify(said))))

test('the names in an answer never change how the words around them are read, and a path stays as it is', async () => {
  answers()
  expect(await request('/v1/people')).toEqual({
    name: 'Ada',
    nicks: { u1: 'Ada' },
    members: [{ name: 'Ada', email: 'a@b.c' }],
    path: TURNING,
  })
})
test('what the reader wrote comes back as it was written', async () => {
  answers()
  expect(await request('/v2/inbox', { raw: true })).toEqual(said)
})
