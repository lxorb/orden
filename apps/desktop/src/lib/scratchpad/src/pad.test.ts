import { beforeEach, expect, test, vi } from 'vitest'

const PAD = '/app/Scratchpad.md'
const WRITING = 'orden:scratchpad-writing'
const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'scratchpad_path') return Promise.resolve(PAD)
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
disk.current = new Disk()
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('../../workspace/src/api')
const { takeLeftBehind } = await import('./left-behind')
const { scratchpad } = await import('./pad')
await (await acrossStarting()).startAcross()
const file = () => disk.current?.files.get(PAD)
beforeEach(() => {
  disk.current?.reset()
  localStorage.clear()
  workspace.closed.restore([])
})
test('words an older version still owed the file land in it once, beside what it says since', async () => {
  disk.current?.files.set(PAD, 'v0')
  localStorage.setItem(WRITING, JSON.stringify({ words: 'v0 typed', over: ['2:15f7u9n'] }))
  await takeLeftBehind()
  expect(file()).toBe('v0 typed')
  expect(localStorage.getItem(WRITING)).toBeNull()
  disk.current?.files.set(PAD, 'other')
  localStorage.setItem(WRITING, JSON.stringify({ words: 'v0 typed', over: [] }))
  await takeLeftBehind()
  expect(file()).toBe('other\n\nv0 typed\n')
  await takeLeftBehind()
  expect(file()).toBe('other\n\nv0 typed\n')
})
test('they stay owed where the file would not read, and nothing is written over it', async () => {
  disk.current?.files.set(PAD, 'a year of notes')
  disk.current?.unreadable.add(PAD)
  localStorage.setItem(WRITING, JSON.stringify({ words: 'typed', over: [] }))
  await takeLeftBehind()
  await expect(scratchpad.append('more')).rejects.toThrow()
  await expect(scratchpad.onDisk()).rejects.toThrow()
  expect(file()).toBe('a year of notes')
  expect(localStorage.getItem(WRITING)).not.toBeNull()
})
test('words the card had not written when the app went are in the file after the next start, once', async () => {
  disk.current?.files.set(PAD, 'base\nnewer\n')
  const draft = {
    kind: 'note' as const,
    path: PAD,
    name: 'Scratchpad.md',
    doc: 'typed\nbase\n',
    base: 'base\n',
    dirty: true,
    cursor: 0,
    scroll: 0,
  }
  workspace.closed.restore([{ paneId: workspace.panes.focusedId, at: 0, draft }])
  await takeLeftBehind()
  expect(file()).toBe('typed\nbase\nnewer\n')
  disk.current?.files.set(PAD, 'base\nnewer\n')
  await takeLeftBehind()
  expect(file()).toBe('base\nnewer\n')
})
