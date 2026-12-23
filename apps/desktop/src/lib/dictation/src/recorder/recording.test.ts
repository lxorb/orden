import 'fake-indexeddb/auto'
import { beforeEach, expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../../test/fake-locks'
import { serveSyncStore } from '../../../../../test/sync-store'
import type { Piece } from './pieces'

const disk = vi.hoisted(() => ({ current: null as import('../../../../../test/disk').Disk | null, full: false }))
const microphone = vi.hoisted(() => ({
  piece: null as ((blob: Blob, type: string) => void) | null,
  full: undefined as (() => void) | undefined,
  opens: Promise.resolve(),
}))
const said = vi.hoisted(() => [] as string[])
vi.mock('../../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../platform/src/tauri')>()),
  isDesktop: false,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const at = disk.current
    if (!at) throw new Error('no disk')
    if (command !== 'save_asset') return at.invoke(command, args)
    if (disk.full) return Promise.reject(new Error('no space left on device'))
    const words = [...(args.bytes as Uint8Array)].join(' ')
    const [stem, extension] = String(args.name).split('.')
    const beside = String(args.notePath).replace(/[^/]*$/, String(args.folder))
    for (let n = 1; ; n++) {
      const name = `${n === 1 ? stem : `${stem} ${n}`}.${extension}`
      const path = `${beside}/${name}`
      if (at.files.has(path) && at.files.get(path) !== words) continue
      at.files.set(path, words)
      return Promise.resolve(`${String(args.folder)}/${name}`)
    }
  },
}))
vi.mock('./microphone', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./microphone')>()),
  listen: async (piece: (blob: Blob, type: string) => void, full?: () => void) => {
    await microphone.opens
    Object.assign(microphone, { piece, full })
    return { type: 'audio/webm', stop: () => Promise.resolve() }
  },
}))
vi.mock('@orden/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/contracts')>()),
  sayNotice: (words: string) => void said.push(words),
}))
vi.stubGlobal('navigator', { userAgent: '', locks: fakeLocks() })
const { Disk, memoryStorage } = await import('../../../../../test/disk')
const files = new Disk()
disk.current = files
vi.stubGlobal('localStorage', memoryStorage())
const { acrossStarting, workspace } = await import('../../../workspace/src/api')
await (await acrossStarting()).startAcross()
const { account } = await import('../../../accounts/src/api')
await account.restore()
const { leaveSpaces, leftGone } = await import('../../../left-spaces/src/api')
const { finishLeft } = await import('./finish')
const { pieces } = await import('./pieces')
const { recorder } = await import('./recording.svelte')
const { take } = await import('./take')
const NOTE = '/space/Lecture.md'
const hand = (...bytes: number[]) => microphone.piece?.(new Blob([new Uint8Array(bytes)]), 'audio/webm')
const ANNA = { id: 'anna', email: 'anna@example.com', name: 'Anna' } as NonNullable<typeof account.user>
const BEN = { ...ANNA, id: 'ben' }
const remote = (id: string, shared: boolean) =>
  ({ id, shared, role: 'owner', blog: { enabled: false } }) as (typeof account.spaces)[number]
function listing(...spaces: typeof account.spaces) {
  account.spaces = spaces
  account.listed = true
}
const store = { ids: {} as Record<string, string> }
serveSyncStore({ remoteIdFor: (root) => store.ids[root] ?? null })
const left = (whose: string | null = null) => pieces.recordings(whose)
const kept = async (whose: string | null = null) => (await pieces.of((await left(whose))[0] ?? '')).length
const sounds = (root = '/space') =>
  [...files.files].filter(([path]) => path.startsWith(`${root}/assets/`)).map(([, words]) => words)
const embeds = (path = NOTE) => files.files.get(path)?.match(/!\[\[recording-[^\]]+\.weba\]\]/g)?.length ?? 0
async function taking() {
  const note = workspace.active?.note
  if (!note) throw new Error('no note is open')
  return take(note, NOTE, () => undefined)
}
beforeEach(async () => {
  files.reset()
  files.files.set(NOTE, '# Lecture\n')
  Object.assign(disk, { full: false })
  microphone.opens = Promise.resolve()
  said.length = 0
  account.user = null
  Object.assign(account, { spaces: [], listed: false })
  store.ids = {}
  for (const id of await pieces.recordings(null, 'anna')) await pieces.drop(id)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  await workspace.loadTree()
  await workspace.open(NOTE)
})
test('a recording whose window died is finished from the disk, once, into its note under the name it has now', async () => {
  const died = await taking()
  hand(1, 2)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  await finishLeft()
  expect(sounds()).toEqual([])
  await workspace.renameOnDisk(NOTE, '/space/Renamed.md', 'file')
  await workspace.fileMoved(NOTE, '/space/Renamed.md', 'file')
  hand(3)
  await vi.waitFor(async () => expect(await kept()).toBe(3))
  const rows = await pieces.of(died.id)
  died.letGo()
  await finishLeft()
  await pieces.put(rows)
  await finishLeft()
  expect(sounds()).toEqual(['1 2 3'])
  expect(embeds('/space/Renamed.md')).toBe(1)
  expect(await left()).toEqual([])
})
test('a recording whose note is gone is kept as a file where the note was', async () => {
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  died.letGo()
  workspace.tabs = []
  files.files.delete(NOTE)
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  expect(files.files.has(NOTE)).toBe(false)
  expect(said).toEqual([expect.stringMatching(/^Saved to recording-.*\.weba$/)])
  expect(await left()).toEqual([])
})
test('a recording whose space is gone is kept as a file in the space that is open', async () => {
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  died.letGo()
  workspace.tabs = []
  files.files.delete(NOTE)
  workspace.changeSpaces(() => [{ id: 'o', name: 'Other', root: '/other' }])
  workspace.activeSpaceId = 'o'
  await finishLeft()
  expect(sounds()).toEqual([])
  expect(sounds('/other')).toEqual(['1'])
  expect(said).toEqual([expect.stringMatching(/^Saved to recording-.*\.weba$/)])
  expect(await left()).toEqual([])
})
test('a recording in a note outside every space stays with that note', async () => {
  await recorder.start()
  hand(1)
  workspace.changeSpaces(() => [{ id: 'o', name: 'Other', root: '/other' }])
  await recorder.stop()
  expect(sounds('/other')).toEqual([])
  expect(embeds()).toBe(1)
  expect(await left()).toEqual([])
})
test('a recording made signed out, in the notes an account left on this device, is finished in its note', async () => {
  leaveSpaces('anna', ['/space'])
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  died.letGo()
  await finishLeft()
  leftGone('/space')
  expect(sounds()).toEqual(['1'])
  expect(embeds()).toBe(1)
})
test('a recording does not go where its note was once that folder is another space, though it is not listed', async () => {
  account.user = ANNA
  store.ids = { '/space': 'r1' }
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept('anna')).toBe(2))
  died.letGo()
  store.ids = { '/space': 'r2' }
  listing(remote('r2', true))
  workspace.changeSpaces(() => [{ id: 'o', name: 'Other', root: '/other' }])
  await finishLeft()
  expect(sounds()).toEqual([])
  expect(await left('anna')).toHaveLength(1)
})
test('a recording left behind goes into a shared space only if it was made there, and waits for one of its own', async () => {
  account.user = ANNA
  listing(remote('r1', true))
  store.ids = { '/space': 'r1' }
  const rows: Piece[][] = []
  for (const byte of [1, 2]) {
    const died = await taking()
    hand(byte)
    await vi.waitFor(async () => expect((await pieces.of(died.id)).length).toBe(2))
    rows.push(await pieces.of(died.id))
    died.letGo()
    await pieces.drop(died.id)
  }
  const [first = [], second = []] = rows
  await pieces.put(first)
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  await pieces.put(second)
  store.ids = { '/space': 'r2' }
  listing(remote('r2', true))
  await finishLeft()
  account.listed = false
  store.ids = {}
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  expect(await left('anna')).toHaveLength(1)
  store.ids = { '/space': 'r2', '/mine': 'r3' }
  listing(remote('r2', true), remote('r3', false))
  workspace.changeSpaces((all) => [...all, { id: 'm', name: 'Mine', root: '/mine' }])
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  expect(sounds('/mine')).toEqual(['2'])
  expect(await left('anna')).toEqual([])
})
test('a recording made without an account is finished in its note after somebody signs in, and nowhere else', async () => {
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  died.letGo()
  workspace.tabs = []
  account.user = ANNA
  store.ids = { '/space': 'r1' }
  listing(remote('r1', false))
  files.files.delete(NOTE)
  await finishLeft()
  expect(sounds()).toEqual([])
  files.files.set(NOTE, '# Lecture\n')
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  expect(embeds()).toBe(1)
  expect(await left()).toEqual([])
})
test('a recording is finished only for the account that made it, and goes with that account', async () => {
  account.user = ANNA
  store.ids = { '/space': 'r1' }
  listing(remote('r1', true))
  await recorder.start()
  hand(1)
  await vi.waitFor(async () => expect(await kept('anna')).toBe(2))
  await account.signOut()
  await vi.waitFor(() => expect(recorder.on || recorder.saving).toBe(false))
  await finishLeft()
  account.user = BEN
  listing(remote('r1', true))
  await finishLeft()
  expect(sounds()).toEqual([])
  account.user = ANNA
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  await recorder.start()
  hand(2)
  await account.signOut('deleted')
  await vi.waitFor(async () => expect(await left('anna')).toEqual([]))
  expect(recorder.on || recorder.saving).toBe(false)
  expect(sounds()).toEqual(['1'])
})
test('without locks a recording is finished only once nothing was added to it for long', async () => {
  const withLocks = navigator
  vi.stubGlobal('navigator', { userAgent: '' })
  const died = await taking()
  hand(1)
  await vi.waitFor(async () => expect(await kept()).toBe(2))
  await finishLeft()
  died.letGo()
  await finishLeft()
  expect(sounds()).toEqual([])
  await pieces.put((await pieces.of(died.id)).map((row) => ({ ...row, written: row.written - 11 * 60_000 })))
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  vi.stubGlobal('navigator', withLocks)
})
test('a second recording does not start while the first is being saved', async () => {
  await recorder.start()
  hand(1)
  const stopping = recorder.stop()
  expect(recorder.saving).toBe(true)
  await recorder.start()
  expect(recorder.on).toBe(false)
  await stopping
  expect(sounds()).toEqual(['1'])
  expect(await left()).toEqual([])
})
test('a full disk at the stop loses nothing: the recording is finished at the next start', async () => {
  await recorder.start()
  hand(1)
  disk.full = true
  await recorder.stop()
  expect(recorder.on).toBe(false)
  expect(said).toEqual(['That recording could not be saved.'])
  disk.full = false
  await finishLeft()
  expect(sounds()).toEqual(['1'])
  expect(embeds()).toBe(1)
})
test('a piece the disk refused stays in the page, and Stop can be pressed again', async () => {
  await recorder.start()
  const put = vi.spyOn(pieces, 'put').mockRejectedValue(new Error('full'))
  hand(1)
  await recorder.stop()
  expect(recorder.on).toBe(true)
  put.mockRestore()
  await recorder.stop()
  expect(recorder.on).toBe(false)
  expect(sounds()).toEqual(['1'])
  expect(embeds()).toBe(1)
  expect(await left()).toEqual([])
})
test('a stop pressed while the microphone opens stops it as soon as it is open', async () => {
  let open = (): void => undefined
  microphone.opens = new Promise((done) => (open = done))
  const started = recorder.start()
  await recorder.stop()
  open()
  await started
  await vi.waitFor(async () => expect(await left()).toEqual([]))
  expect(recorder.on).toBe(false)
})
test('a recording that grows full stops and is kept, not left listening', async () => {
  await recorder.start()
  hand(1)
  microphone.full?.()
  await vi.waitFor(() => expect(embeds()).toBe(1))
  expect(recorder.on).toBe(false)
})
