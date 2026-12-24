import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../../test/machine'
import { fakeLocks } from '../../../../../test/fake-locks'
import { serveSyncStore } from '../../../../../test/sync-store'
import { joined, RATE, room, voice } from '../sound.fixture'

const microphone = vi.hoisted(() => ({ heard: (_sound: Float32Array): void => undefined }))
vi.mock('../capture', () => ({
  capture: (heard: (sound: Float32Array) => void) => {
    microphone.heard = heard
    return Promise.resolve(() => undefined)
  },
}))
const files = vi.hoisted(() => new Map<string, Uint8Array>())
vi.mock('../../../platform/src/tauri', () =>
  machine({
    isDesktop: false,
    invoke: (command: string, args: Record<string, unknown> = {}) => {
      if (command !== 'save_asset') return disk.invoke(command, args)
      files.set(String(args.name), args.bytes as Uint8Array)
      return Promise.resolve(`${String(args.folder)}/${String(args.name)}`)
    },
  }),
)
vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
let service: () => Promise<Response>
vi.stubGlobal('fetch', (url: string) =>
  url.includes('/v1/ask/heard') ? service() : Promise.reject(new TypeError('offline')),
)
serveSyncStore({ remoteIdFor: () => 'notes' })
const { workspace } = await import('../../../workspace/src/api')
const { account } = await import('../../../accounts/src/api')
await account.restore()
const { listen } = await import('../listening')
const { finishLeft } = await import('./finish')
const { pieces } = await import('./pieces')
const says = (said: string | null) => () => Promise.resolve(Response.json({ said, language: 'en' }))
const cutShort = () =>
  new ReadableStream<Uint8Array>({
    start: (to) => {
      to.enqueue(new TextEncoder().encode('{"said":"live'))
      to.error(new TypeError('the connection broke'))
    },
  })
const left = () => pieces.recordings(null, 'anna')
let field: HTMLTextAreaElement
async function spoken() {
  service = says('live words')
  const hooks = { level: () => undefined, over: () => undefined, ended: () => undefined }
  const one = await listen(field, 'account', [], hooks)
  microphone.heard(joined(room(0.5), voice(3)))
  await vi.waitFor(() => expect(field.value).toBe('live words'))
  return one
}
beforeEach(async () => {
  disk.reset()
  files.clear()
  field = document.createElement('textarea')
  document.body.append(field)
  account.token = 'a-session'
  account.user = { id: 'anna', email: 'anna@example.com', name: 'Anna' }
  Object.assign(account, {
    listed: true,
    spaces: [{ id: 'notes', shared: false, role: 'owner', blog: { enabled: false } }],
  })
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  for (const id of await left()) await pieces.drop(id)
})
test.each([
  ['fails', () => Promise.resolve(Response.json({ error: 'no' }, { status: 503 }))],
  ['cannot be reached', () => Promise.reject(new TypeError('offline'))],
  ['breaks off', () => Promise.resolve(new Response(cutShort()))],
  ['answers half', () => Promise.resolve(new Response('{"said":"live'))],
])(
  'a service that %s takes no word away, and the sound stays on the disk until its words are written',
  async (_, how) => {
    const one = await spoken()
    service = how
    await expect(one.finish()).rejects.toThrow()
    expect(field.value).toBe('live words')
    expect(await left()).toHaveLength(1)
    service = says('All of the words.')
    await one.finish({ field, engine: 'account', words: [] })
    expect(field.value).toBe('All of the words.')
    await vi.waitFor(async () => expect(await left()).toEqual([]))
  },
)
test('an app that stops while it listens finds the sound at its next start and keeps it as a file', async () => {
  const one = await spoken()
  await vi.waitFor(async () => {
    const [id = ''] = await left()
    expect((await pieces.of(id)).at(-1)?.bytes.byteLength).toBeGreaterThan(0)
  })
  await finishLeft()
  expect(files.size).toBe(0)
  one.part()
  await vi.waitFor(async () => {
    await finishLeft()
    expect(await left()).toEqual([])
  })
  const [[name, bytes] = ['', new Uint8Array()]] = files
  expect(name).toMatch(/^recording-.*\.wav$/)
  expect(bytes.length).toBe(44 + 3.5 * RATE * 2)
  expect(new TextDecoder().decode(bytes.subarray(0, 4))).toBe('RIFF')
})
test('a service that hears nothing in the end leaves the words it heard before', async () => {
  const one = await spoken()
  service = says(null)
  await one.finish()
  expect(field.value).toBe('live words')
})
test('speech is kept through a sign-out, and let go by Escape', async () => {
  ;(await spoken()).part()
  expect(await left()).toHaveLength(1)
  ;(await spoken()).cancel()
  await vi.waitFor(async () => expect(await left()).toHaveLength(1))
})
