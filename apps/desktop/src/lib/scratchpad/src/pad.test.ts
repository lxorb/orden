import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const PAD = '/app/Scratchpad.md'
const WRITING = 'orden:scratchpad-writing'
vi.mock('../../platform/src/tauri', () => machine())
const { workspace, acrossStarting } = await import('../../workspace/src/api')
const { account } = await import('../../accounts/src/api')
const { pads } = await import('../../platform/src/api')
const { takeFromDeleted, takeLeftBehind } = await import('./left-behind')
const { isScratchpad, wakeScratchpad } = await import('./api')
const { scratchpad } = await import('./pad')
await (await acrossStarting()).startAcross()
const file = () => disk.files.get(PAD)
beforeEach(() => {
  disk.reset()
  localStorage.clear()
  workspace.closed.restore([])
})
test('words an older version still owed the file land in it once, beside what it says since', async () => {
  disk.files.set(PAD, 'v0')
  localStorage.setItem(WRITING, JSON.stringify({ words: 'v0 typed', over: ['2:15f7u9n'] }))
  await takeLeftBehind()
  expect(file()).toBe('v0 typed')
  expect(localStorage.getItem(WRITING)).toBeNull()
  disk.files.set(PAD, 'other')
  localStorage.setItem(WRITING, JSON.stringify({ words: 'v0 typed', over: [] }))
  await takeLeftBehind()
  expect(file()).toBe('other\n\nv0 typed\n')
  await takeLeftBehind()
  expect(file()).toBe('other\n\nv0 typed\n')
})
test('they stay owed where the file would not read, and nothing is written over it', async () => {
  disk.files.set(PAD, 'a year of notes')
  disk.unreadable.add(PAD)
  localStorage.setItem(WRITING, JSON.stringify({ words: 'typed', over: [] }))
  await takeLeftBehind()
  await expect(scratchpad.append('more')).rejects.toThrow()
  await expect(scratchpad.onDisk()).rejects.toThrow()
  expect(file()).toBe('a year of notes')
  expect(localStorage.getItem(WRITING)).not.toBeNull()
})
test('words the card had not written when the app went are in the file after the next start, once', async () => {
  disk.files.set(PAD, 'base\nnewer\n')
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
  disk.files.set(PAD, 'base\nnewer\n')
  await takeLeftBehind()
  expect(file()).toBe('base\nnewer\n')
})
test('is the note of the account that is signed in, once it is here, and nobody else’s', async () => {
  const mine = '/spaces/.orden/.pads/ida/Scratchpad.md'
  pads().change(() => ({ ida: { folder: 'ida' } }))
  expect(await scratchpad.where()).toBe(PAD)
  Object.assign(account, { user: { id: 'noah' } })
  expect(await scratchpad.where()).toBe(PAD)
  Object.assign(account, { user: { id: 'ida' } })
  expect(await scratchpad.where()).toBe(mine)
  disk.files.set(mine, 'milk\n')
  disk.files.set(PAD, 'written signed out\n')
  await scratchpad.append('eggs')
  expect([disk.files.get(mine), await scratchpad.onDisk()]).toEqual(['milk\n\neggs\n', 'written signed out\n'])
  Object.assign(account, { user: null })
  vi.spyOn(account, 'isGone').mockImplementation((owner) => owner === 'ida')
  await takeFromDeleted()
  pads().change(() => ({ ida: { folder: 'ida' } }))
  await takeFromDeleted()
  expect(file()).toBe('written signed out\n\nmilk\n\neggs\n')
  expect(pads().now).toEqual({})
})
test('a tab turns to the note once both read the same, and not while something is typed', async () => {
  const mine = '/spaces/.orden/.pads/ida/Scratchpad.md'
  disk.files.set(PAD, 'milk\n')
  disk.files.set(mine, '')
  await workspace.open(PAD, { asNote: true })
  const tab = workspace.tabs.find((one) => one.path === PAD)
  pads().change(() => ({ ida: { folder: 'ida' } }))
  Object.assign(account, { user: { id: 'ida' } })
  await scratchpad.follows()
  expect([await scratchpad.turned('milk\n'), tab?.path]).toEqual([false, PAD])
  disk.files.set(mine, 'milk\n')
  tab?.note.live?.edit([{ from: 5, to: 5, insert: 'eggs' }], { userEvent: 'input.type' })
  expect([await scratchpad.turned('milk\n'), tab?.path]).toEqual([false, PAD])
  expect(file()).toBe('milk\neggs')
  disk.files.set(mine, 'milk\r\neggs')
  expect([await scratchpad.turned('milk\neggs'), tab?.path]).toEqual([true, mine])
  Object.assign(account, { user: null })
  await scratchpad.follows()
  expect(tab?.path).toBe(PAD)
  if (tab) workspace.close(tab.id, false)
  pads().change(() => ({}))
})
test('undo in the open card takes back what was typed there, never the words that came from another device', async () => {
  disk.files.set(PAD, 'base\n')
  const card = await workspace.glance(PAD)
  const live = card?.note.live
  live!.edit([{ from: 0, to: 0, insert: 'mine ' }], { userEvent: 'input.type' })
  expect(await scratchpad.arrived('mine base\n', [{ from: 9, to: 9, insert: ' theirs' }])).toBe('mine base theirs\n')
  live?.undo({} as never)
  expect(card?.note.text).toBe('base theirs\n')
  card?.release()
})
test('is told by its place, never by its name: a file of another program called the same opens as itself', async () => {
  const foreign = '/home/me/project/Scratchpad.md'
  disk.files.set(PAD, 'the pad\n')
  disk.files.set(foreign, 'a file of another program\n')
  await wakeScratchpad()
  await workspace.open(PAD, { asNote: true })
  await workspace.open(foreign)
  await vi.waitFor(() => expect(workspace.tabs.map((tab) => tab.path)).toEqual([PAD, foreign]))
  expect([PAD, foreign, '/spaces/.orden/.pads/ida/Scratchpad.md'].map(isScratchpad)).toEqual([true, false, true])
  expect(isScratchpad('/spaces/.orden/.pads/ida/More/Scratchpad.md')).toBe(false)
  expect([disk.files.get(PAD), disk.files.get(foreign)]).toEqual(['the pad\n', 'a file of another program\n'])
})
