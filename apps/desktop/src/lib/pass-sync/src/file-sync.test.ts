import { afterEach, describe, expect, test, vi } from 'vitest'
import { SignIn } from '../../accounts/src/api'
import { BYTES_WITHIN, LATE } from '../../platform/src/timing'
import { Left } from '../../ui-kit/src/api'
import { FileRefused, fileApi, type FileApi } from './file-api'
import { waitingFiles, type FileWaiting } from './file-queue'
import { pushedFiles, type WorldFiles } from './file-sync'
import type { SyncWorld } from './sync-world'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const BYTES = new Uint8Array([1, 2, 3])
const ME: Parameters<typeof fileApi>[1] = { ask: (question) => question('t') }
function worldWith(waiting: FileWaiting[], put: FileApi['put'], held: object | null = null) {
  const kept = new Map<string, unknown>([['files-waiting', waiting]])
  const sent: string[] = []
  const rows = {
    items: () => Promise.resolve(waiting.map((one) => ({ id: one.item, vault: 'v', deleted: false }))),
    read: (key: string) => Promise.resolve(kept.get(key)),
  }
  const files: WorldFiles = {
    api: {
      put: async (vault, item, file, part, parts, bytes) => {
        await put(vault, item, file, part, parts, bytes)
        sent.push(item)
      },
      get: () => Promise.resolve(new Uint8Array()),
      list: () => Promise.resolve([]),
      remove: () => Promise.resolve(),
    },
    parts: () => Promise.resolve([{ item: '', file: '', part: 0, parts: 1, bytes: BYTES }]),
  }
  const whole = async <T>(run: (held: unknown) => Promise<{ change?: { meta: [string, unknown][] }; answer: T }>) => {
    const { change, answer } = await run(held)
    for (const [key, value] of change?.meta ?? []) kept.set(key, value)
    return answer
  }
  const world = {
    rows,
    exclusive: whole,
    whole,
    files: () => Promise.resolve(files),
  } as unknown as SyncWorld
  return { world, rows, sent }
}
const waiting = (item: string): FileWaiting => ({ item, file: `${item}-f`, parts: 1, gone: null })
describe('an attachment the account will not take now', () => {
  test.each([
    ['out of space', () => new FileRefused(507, 'out of space')],
    ['a server fault', () => new FileRefused(503, 'could not reach the server')],
    ['no network', () => new TypeError('Failed to fetch')],
  ])('for %s stays queued and lets the rest of the sync go on', async (_what, failure) => {
    const { world, rows, sent } = worldWith([waiting('a'), waiting('b')], (_v, item) =>
      item === 'a' ? Promise.reject(failure()) : Promise.resolve(),
    )
    await expect(pushedFiles(world)).resolves.toBe('stuck')
    expect(sent).toEqual(['b'])
    expect(await waitingFiles(rows)).toEqual([waiting('a')])
  })
  test('that is refused for good stays with the reason and is not sent again', async () => {
    const put = vi.fn(() => Promise.reject(new FileRefused(413, 'too big', true)))
    const { world, rows } = worldWith([waiting('a')], put)
    await pushedFiles(world)
    await pushedFiles(world)
    expect(put).toHaveBeenCalledOnce()
    expect(await waitingFiles(rows)).toEqual([{ ...waiting('a'), refused: 'too big' }])
  })
  test('for the role is sent once the role allows it', async () => {
    const vault = { role: 'viewer' }
    const item = { id: 'a', vault: 'v', attachments: [{ id: 'a-f' }] }
    const held = { vaults: new Map([['v', { vault }]]), places: new Map([['v a', { item }]]) }
    const refused = [{ ...waiting('a'), refused: 'your role in this vault does not allow that' }]
    const { world, rows, sent } = worldWith(refused, () => Promise.resolve(), held)
    await pushedFiles(world)
    expect(sent).toEqual([])
    vault.role = 'editor'
    await pushedFiles(world)
    expect(sent).toEqual(['a'])
    expect(await waitingFiles(rows)).toEqual([])
  })
  test.each([403, 413])('that something in the way answers %i for stays queued', async (status) => {
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('<html>blocked</html>', { status })))
    const real = fileApi('https://orden.so', ME)
    const { world, rows } = worldWith([waiting('a')], (...args) => real.put(...args))
    await expect(pushedFiles(world)).resolves.toBe('stuck')
    expect(await waitingFiles(rows)).toEqual([waiting('a')])
  })
  test('for a fault of this device still stops the sync', async () => {
    const { world } = worldWith([waiting('a')], () => Promise.reject(new RangeError('broken')))
    await expect(pushedFiles(world)).rejects.toThrow(RangeError)
  })
})
test.each([
  ['its item no longer lists it', [{ id: 'a', attachments: [] }], 1],
  ['its item lists it again', [{ id: 'a', attachments: [{ id: 'a-f' }] }], 0],
  ['its item is not on this device any more', [], 0],
])('an attachment is deleted at the account only while it is known to be off: %s', async (_when, items, times) => {
  const held = { places: new Map(items.map((item) => [`v ${item.id}`, { item }])) }
  const { world, rows } = worldWith([{ ...waiting('a'), gone: 'v' }], () => Promise.resolve(), held)
  const files = await world.files?.()
  const remove = vi.spyOn(files!.api, 'remove')
  await pushedFiles(world)
  expect(remove).toHaveBeenCalledTimes(times)
  expect(await waitingFiles(rows)).toEqual([])
})
test('a file part still arriving when the next person signs in is not handed over', async () => {
  let current = 'ada'
  const answer = new Response()
  answer.arrayBuffer = () => {
    current = 'bo'
    return Promise.resolve(new Uint8Array(BYTES).buffer)
  }
  const ada = fileApi('https://orden.so', new SignIn('ada', () => current), () => Promise.resolve(answer))
  await expect(ada.get('v', 'i', 'f', 0)).rejects.toBeInstanceOf(Left)
})
describe('a file part sent to the account', () => {
  test('that never finishes is given up, as a network that is not there', async () => {
    vi.useFakeTimers()
    vi.stubGlobal(
      'fetch',
      (_url: string, init: RequestInit) =>
        new Promise((_done, refuse) => {
          init.signal?.addEventListener('abort', () => refuse(new DOMException('aborted', 'AbortError')))
        }),
    )
    const asked = fileApi('https://orden.so', ME).put('v', 'i', 'f', 0, 1, new Uint8Array(BYTES))
    const failed = expect(asked).rejects.toThrow(new TypeError(LATE))
    await vi.advanceTimersByTimeAsync(BYTES_WITHIN + 1)
    await failed
  })
})
