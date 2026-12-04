import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import type { OpsResponse } from '@orden/sync-core'
import { call, pastGuest, signIn, type TestEnv, testEnv } from './harness'
import { live } from './sync2'

let env: TestEnv
let owner: string
beforeEach(async () => {
  env = testEnv()
  live(env)
  owner = await signIn(env, 'owner@example.com')
})
afterEach(() => env.close())
async function made(name: string): Promise<string> {
  const space = (await call(env, '/v1/spaces', { token: owner, body: { name } })).json.space.id
  await call(env, `/v2/spaces/${space}/prepare`, { token: owner, method: 'POST' })
  return space
}
async function hashOf(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
function bytes(length: number, seed = 1): Uint8Array {
  return Uint8Array.from({ length }, (_, at) => (at * 31 + seed) % 251)
}
async function upload(data: Uint8Array, token: string, space?: string) {
  return call(env, `/v2/blobs/${await hashOf(data)}${space ? `?space=${space}` : ''}`, {
    method: 'PUT',
    token,
    raw: data,
    headers: { 'content-type': 'application/pdf' },
  })
}
let counter = 0
async function place(space: string, hash: string, token: string) {
  counter += 1
  const id = `file-${String(counter)}`
  const answer = await call<OpsResponse>(env, `/v2/spaces/${space}/ops`, {
    token,
    body: { ops: [{ op: `op-${id}`, t: 'create', id, kind: 'file', parent: null, name: `${id}.pdf`, hash, seen: 0 }] },
  })
  expect(answer.status, answer.text).toBe(200)
  return { id, result: answer.json.results[0] }
}
const rows = () => env.db.prepare('select hash, user_id from blobs').all() as { hash: string; user_id: string }[]
describe('a guest of a whole space adds no file to it (lxorb/orden-issues#1973)', () => {
  for (const role of ['write', 'read'] as const) {
    test(`one who could ${role} is refused, and nothing is kept or read`, async () => {
      const space = await made('Shared')
      const guest = (await pastGuest(env, space, role)).token
      const held = bytes(2048, 7)
      const hash = await hashOf(held)
      expect((await upload(held, owner, space)).status).toBe(201)
      const { id } = await place(space, hash, owner)
      const before = rows()
      expect((await upload(bytes(4096), guest, space)).status).toBe(404)
      expect((await upload(bytes(4096), guest)).status).toBe(400)
      expect((await call(env, '/v2/blobs/have', { token: guest, body: { hashes: [hash], space } })).status).toBe(400)
      expect((await call(env, `/v2/files/${space}/${id}`, { token: guest })).status).toBe(404)
      expect(rows()).toEqual(before)
    })
  }
})
