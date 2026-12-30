import { createHash } from 'node:crypto'
import { describe, expect, test, vi } from 'vitest'
import { signedIn } from '../../../../test/signed-in'
import { frame, unframe } from '@orden/sync-core'
import { testDevice } from '../test/test-device'
import { Engine } from './engine'
import type { World } from './api'
import { put } from './store'
import { entryRow, spaceRows } from '../test/sim-device'
import { accountOver, readingOver, Refused, remoteFiles } from './transport'
import { parseQuery } from '@orden/scan/search/query'

const SPACE = 'space-1'
async function made(fetch: (request: Request) => Promise<Response>) {
  const files = { 'Plan.md': 'We ship on Monday.\n' }
  const device = await testDevice({ fetch, token: 'token-1', files })
  const core = device.engine.core
  core.addSpace(SPACE, device.root, 'owner')
  await core.commit()
  await device.engine.created(`${device.root}/Plan.md`, false, 'We ship on Monday.\n')
  return device
}
describe('the engine over the network', () => {
  test.each([
    ['no network', () => Promise.reject(new TypeError('Failed to fetch'))],
    ['a busy account', () => Promise.resolve(new Response('', { status: 429 }))],
    ['a proxy that timed out', () => Promise.resolve(new Response('', { status: 408 }))],
    ['a failing account', () => Promise.resolve(new Response('', { status: 503 }))],
  ])('%s is no answer: the pass stops and the new note waits', async (_said, fetch) => {
    const device = await made(fetch)
    expect(await device.engine.pass(SPACE)).toEqual({
      pulled: 0,
      pushed: 0,
      reached: false,
      finished: false,
      resting: false,
      full: false,
      stranger: false,
      unanswered: new Map(),
    })
    expect(device.engine.waiting(SPACE)).toBe(true)
    expect(device.disk.files.get(`${device.root}/Plan.md`)).toBe('We ship on Monday.\n')
  })
  test('a refusal is never read as offline', async () => {
    const device = await made(() => Promise.resolve(Response.json({ error: 'session ended' }, { status: 401 })))
    const passing = device.engine.pass(SPACE)
    await expect(passing).rejects.toBeInstanceOf(Refused)
    await expect(passing).rejects.toMatchObject({ status: 401, message: 'session ended' })
  })
  test('a request names the session and the device and carries the framed body', async () => {
    const asked: Request[] = []
    const device = await made((request) => {
      asked.push(request)
      return Promise.resolve(new Response('', { status: 503 }))
    })
    await device.engine.pass(SPACE)
    const [ops] = asked
    expect(ops?.method).toBe('POST')
    expect(new URL(ops?.url ?? '').pathname).toBe(`/v2/spaces/${SPACE}/ops`)
    expect(ops?.headers.get('authorization')).toBe('Bearer token-1')
    expect(ops?.headers.get('x-orden-device')).toBe('one')
    expect(ops?.headers.get('content-type')).toBe('application/octet-stream')
    const body = unframe(new Uint8Array(await ops!.arrayBuffer())) as {
      ops: { t: string; name: string }[]
    }
    expect(body.ops).toEqual([expect.objectContaining({ t: 'create', name: 'Plan.md' })])
  })
})
describe('a request made while the window goes (#2269)', () => {
  test.each([
    ['hidden', true],
    ['visible', false],
  ])('outlives the page only while it is %s', async (visibilityState, kept) => {
    const asked: Request[] = []
    const device = await made((request) => {
      asked.push(request)
      return Promise.resolve(new Response('', { status: 503 }))
    })
    vi.stubGlobal('document', { visibilityState })
    try {
      await device.engine.pass(SPACE)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(asked[0]?.keepalive).toBe(kept)
  })
})
describe('which device asks (#2280)', () => {
  const HUB_DEVICE = 'a1b2c3d4e5f60718'
  function reaching(asked: Request[], deviceId?: () => string | null) {
    return {
      base: 'https://sync.test',
      signIn: () => signedIn('token-1'),
      device: () => 'Laptop',
      ...(deviceId ? { deviceId } : {}),
      fetch: (request: Request) => {
        asked.push(request)
        return Promise.resolve(new Response('', { status: 503 }))
      },
    }
  }
  test('every v2 request names the device the hub knows, beside its name', async () => {
    const asked: Request[] = []
    const over = reaching(asked, () => HUB_DEVICE)
    await accountOver(over).ask('push', { docs: [] }, 's')
    await accountOver(over).ask('feed', { since: 0 }, 's')
    await remoteFiles(over).replace('s', 'f', 'h', 'b')
    await readingOver(over).index('s', ['f'])
    expect(asked.map((one) => one.headers.get('x-orden-device-id'))).toEqual([
      HUB_DEVICE,
      HUB_DEVICE,
      HUB_DEVICE,
      HUB_DEVICE,
    ])
    expect(asked.map((one) => one.headers.get('x-orden-device'))).toEqual(['Laptop', 'Laptop', 'Laptop', 'Laptop'])
  })
  test('no v2 request is answered from what the browser kept', async () => {
    const asked: Request[] = []
    await accountOver(reaching(asked)).ask('feed', { since: 0 }, 's')
    await remoteFiles(reaching(asked)).down('s', 'f')
    expect(asked.map((one) => one.cache)).toEqual(['no-store', 'no-store'])
  })
  test('with no device id known yet, sends no such header', async () => {
    const asked: Request[] = []
    await accountOver(reaching(asked, () => null)).ask('push', { docs: [] }, 's')
    await accountOver(reaching(asked)).ask('push', { docs: [] }, 's')
    expect(asked.map((one) => one.headers.has('x-orden-device-id'))).toEqual([false, false])
  })
})
describe('a file’s bytes over the network', () => {
  test.each([
    ['is fetched', 'old', 'now'],
    ['is kept and held apart where it was changed here since', 'mine', 'mine'],
  ])('a file kept here as the newest although the account has another %s', async (_said, here, after) => {
    const bytes = (words: string) => new TextEncoder().encode(words)
    const hash = (words: string) => createHash('sha256').update(words).digest('hex')
    const name = 'Plan.base'
    const sinces: (string | null)[] = []
    const now = { hash: hash('now'), size: 3, by: 'two', at: 1 }
    const item = { id: 'f', kind: 'file', parent: null, name, seq: 3, deleted: false, ...now }
    const device = await testDevice({
      token: 'token-1',
      files: { [name]: bytes(here) },
      fetch: (request) => {
        const { pathname, searchParams } = new URL(request.url)
        if (pathname.startsWith('/v2/files/')) return Promise.resolve(new Response(bytes('now')))
        if (!pathname.endsWith('/feed')) return Promise.resolve(new Response('', { status: 503 }))
        sinces.push(searchParams.get('since'))
        const items = sinces.length === 1 ? [item] : []
        return Promise.resolve(new Response(new Uint8Array(frame({ items, cursor: 3, more: false }))))
      },
    })
    const { world, store } = device.engine.core
    const kept = { file_key: hash('old'), written_hash: hash('old') }
    const entry = entryRow({ id: 'f', space_id: SPACE, kind: 'file', name, seq: 3, ...kept })
    await store.write([...spaceRows(SPACE, device.root, 3), put('entries', entry)])
    for (let start = 0; start < 2; start += 1) {
      const engine = await Engine.start(world as World, store)
      await engine.foreign(`${device.root}/${name}`)
      await engine.pass(SPACE)
      expect(new TextDecoder().decode(device.disk.bytes.get(`${device.root}/${name}`))).toBe(after)
      expect(engine.core.isHeld('f')).toBe(here === 'mine')
    }
    expect(sinces).toEqual(['0', '3'])
    expect(device.asked.filter((one) => one.startsWith('PUT'))).toEqual([])
  })
  const over = (status: number) =>
    remoteFiles({
      base: 'https://sync.test',
      signIn: () => signedIn('token-1'),
      device: () => 'one',
      fetch: () => Promise.resolve(Response.json({ error: 'out of space' }, { status })),
    })
  test('an account with no room for them is an answer, not none', async () => {
    expect(await over(507).up('h', new Uint8Array([1]))).toBe('full')
    expect(await over(413).up('h', new Uint8Array([1]))).toBe(false)
    expect(await over(503).up('h', new Uint8Array([1]))).toBeNull()
    expect(await over(507).down('s', 'f')).toBeNull()
  })
  test('a session that ended or a space that has gone refuses no file', async () => {
    expect(await over(401).up('h', new Uint8Array([1]))).toBeNull()
    expect(await over(404).up('h', new Uint8Array([1]))).toBeNull()
  })
  test('only the account refuses new bytes, not something in the way', async () => {
    const answering = (status: number, body: string) =>
      remoteFiles({
        base: 'https://sync.test',
        signIn: () => signedIn('token-1'),
        device: () => 'one',
        fetch: () => Promise.resolve(new Response(body, { status })),
      })
    expect(await answering(403, '<html>blocked</html>').replace('s', 'f', 'h', 'b')).toBeNull()
    expect(await answering(404, 'Not found').replace('s', 'f', 'h', 'b')).toBeNull()
    expect(await over(403).replace('s', 'f', 'h', 'b')).toEqual({ refused: 'role' })
    expect(await over(404).replace('s', 'f', 'h', 'b')).toEqual({ gone: true })
  })
  test('an account that lacks the new bytes says so apart from a file that has gone', async () => {
    const lacking = remoteFiles({
      base: 'https://sync.test',
      signIn: () => signedIn('token-1'),
      device: () => 'one',
      fetch: () => Promise.resolve(Response.json({ error: 'no such file', blob: 'h' }, { status: 404 })),
    })
    expect(await lacking.replace('s', 'f', 'h', 'b')).toEqual({ lost: true })
  })
  test('asks which bytes it keeps for the space they are in', async () => {
    const bodies: unknown[] = []
    const asking = remoteFiles({
      base: 'https://sync.test',
      signIn: () => signedIn('token-1'),
      device: () => 'one',
      fetch: async (request) => {
        bodies.push(await request.json())
        return Response.json({ kept: ['h'] })
      },
    })
    expect(await asking.have?.('s', ['h', 'i'])).toEqual(new Set(['h']))
    expect(bodies).toEqual([{ space: 's', hashes: ['h', 'i'] }])
  })
  test('an account that cannot say which bytes it keeps says nothing', async () => {
    expect(await over(404).have?.('s', ['h'])).toBeNull()
    expect(await over(503).have?.('s', ['h'])).toBeNull()
  })
})
describe('what a browser asks about the notes it keeps no words of (#1126)', () => {
  const over = (answer: () => Promise<Response>) =>
    readingOver({
      base: 'https://account.test',
      signIn: () => signedIn('token-1'),
      device: () => 'Browser',
      fetch: answer,
    })
  const json = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }))
  const request = { query: parseQuery('plan'), terms: [], limit: 10 }
  test('reads the answers', async () => {
    const items = [{ id: 'n1', refused: 'gone' }]
    expect(await over(() => json({ items })).index(SPACE, ['n1'])).toEqual(items)
    const page = { hits: [], loose: [], after: null, ended: 'whole' }
    expect(await over(() => json(page)).search(SPACE, request)).toEqual(page)
  })
  test('an account with no such route is one from before them: missing', async () => {
    const router = () => Promise.resolve(new Response('404 Not Found', { status: 404 }))
    expect(await over(router).index(SPACE, ['n1'])).toBe('missing')
    expect(await over(router).search(SPACE, request)).toBe('missing')
  })
  test('a space it does not have, no network or a busy account is no answer', async () => {
    for (const answer of [
      () => json({ error: 'no such space' }, 404),
      () => Promise.reject(new TypeError('Failed to fetch')),
      () => json({}, 503),
    ]) {
      expect(await over(answer).index(SPACE, ['n1'])).toBeNull()
      expect(await over(answer).search(SPACE, request)).toBeNull()
    }
  })
})
