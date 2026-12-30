import { beforeEach, describe, expect, test } from 'vitest'
import { readSpaceFiles } from '../src/sync-server-engine/src/spaces/files'
import { call, file, keepsFiles, signIn, type TestEnv, testEnv } from './harness'

let env: TestEnv
let token: string
let space: string
const { hash: PAPER, bytes: BYTES } = file(64, 1)
beforeEach(async () => {
  env = testEnv()
  token = await signIn(env, 'a@b.dev')
  const created = await call(env, '/v1/spaces', { token, body: { name: 'Field notes' } })
  space = created.json.space.id
})
function upload(hash: string, type = 'application/pdf') {
  return call(env, `/v1/blobs/${hash}`, {
    method: 'PUT',
    token,
    raw: BYTES,
    headers: { 'content-type': type },
  })
}
describe('a PDF as a blob', () => {
  test('is stored like a picture is', async () => {
    const response = await upload(PAPER)
    expect(response.status).toBe(201)
    expect(response.json.stored).toBe(true)
  })
  test('and not served at all while it is nobody’s published file', async () => {
    await upload(PAPER)
    expect((await call(env, `/i/${PAPER}.pdf`)).status).toBe(404)
    keepsFiles(env, space, [{ path: 'reading/paper.pdf', hash: PAPER }])
    expect((await call(env, `/i/${PAPER}.pdf`)).status).toBe(404)
  })
  test('while a picture is served to the account that keeps it, and to nobody by its hash alone', async () => {
    await upload(PAPER, 'image/png')
    expect((await call(env, `/i/${PAPER}.png`)).status).toBe(404)
    const response = await call(env, `/i/${PAPER}.png`, { token })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('image/png')
  })
  test('with the parameters after the type left off', async () => {
    expect((await upload(PAPER, 'application/pdf; charset=binary')).status).toBe(201)
  })
  test('up to a size a whole scanned paper fits in', async () => {
    const response = await call(env, `/v1/blobs/${PAPER}`, {
      method: 'PUT',
      token,
      raw: BYTES,
      headers: { 'content-type': 'application/pdf', 'content-length': String(48 * 1024 * 1024) },
    })
    expect(response.status).toBe(201)
  })
  test('and no further, so one file cannot exhaust the worker', async () => {
    const response = await call(env, `/v1/blobs/${PAPER}`, {
      method: 'PUT',
      token,
      raw: BYTES,
      headers: { 'content-type': 'application/pdf', 'content-length': String(96 * 1024 * 1024) },
    })
    expect(response.status).toBe(413)
  })
  test('while a picture keeps the smaller limit it had', async () => {
    const response = await call(env, `/v1/blobs/${PAPER}`, {
      method: 'PUT',
      token,
      raw: BYTES,
      headers: { 'content-type': 'image/png', 'content-length': String(48 * 1024 * 1024) },
    })
    expect(response.status).toBe(413)
  })
  test('and nothing else is stored at all', async () => {
    expect((await upload(PAPER, 'application/zip')).status).toBe(415)
    expect((await upload(PAPER, 'text/html')).status).toBe(415)
  })
})
describe('reading the column back', () => {
  test('leaves out anything in it that is not a file', () => {
    const raw = JSON.stringify([
      { path: 'paper.pdf', hash: PAPER },
      { path: 'shot.png', hash: PAPER },
      { path: '../out.pdf', hash: PAPER },
      { path: 'paper.pdf' },
      'nonsense',
    ])
    expect(readSpaceFiles(raw)).toEqual([{ path: 'paper.pdf', hash: PAPER }])
  })
  test('reads nothing at all as nothing', () => {
    expect(readSpaceFiles('')).toEqual([])
    expect(readSpaceFiles('[]')).toEqual([])
    expect(readSpaceFiles('{"files":[]}')).toEqual([])
  })
})
