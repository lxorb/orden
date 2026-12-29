import '../../sync-ports'
import { needPort, providePort } from '@orden/contracts'
import { afterEach, expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import type { FileOp } from '../../file-ops/src/api'
import type { NoteDoc } from '../../documents/src/api'

const { Disk } = await import('../../../../test/disk')
const d = new Disk()
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) =>
    d.invoke(command === 'path_exists' ? 'file_there' : command, args) as Promise<T>,
})
const { workspace, acrossStarting, outsideHearing } = await import('./api')
await (await acrossStarting()).startAcross()
const { heardNews } = await outsideHearing()
const { windows, wordsHash } = await import('../../platform/src/api')
const { links } = await import('../../link-index/src/api')
afterEach(() => vi.restoreAllMocks())

const ROOT = '/s'
const PATH = '/s/Diary.md'
const removed = { op: 'removed', path: PATH, kind: 'file', root: ROOT } as const
async function opened(typed?: string, looked = true): Promise<NoteDoc> {
  d.reset()
  d.folders.add(ROOT)
  d.files.set(PATH, 'diary\n')
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: ROOT }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
  await workspace.open(PATH)
  const note = workspace.active!.note
  if (looked) await note.lastSeenIn()
  if (typed) note.replace(typed)
  return note
}
const watchSaw = () =>
  heardNews({ root: ROOT, scan: false, gone: false, changes: [{ kind: 'removed', path: PATH, dir: false, id: 'a' }] })
function busHears(): { ops: FileOp[]; removed: Promise<void> } {
  const ops: FileOp[] = []
  let heard: () => void = () => undefined
  const removed = new Promise<void>((resolve) => (heard = resolve))
  const stop = workspace.fileOps.follow((op) => {
    ops.push(op)
    if (op.op !== 'removed') return
    stop()
    heard()
  })
  return { ops, removed }
}
test('a delete another window tells of is told here once and not said back', async () => {
  await opened()
  d.files.delete(PATH)
  const bus = busHears()
  const said = vi.spyOn(windows, 'say')
  const other = new BroadcastChannel('orden:windows')
  other.postMessage({ kind: 'file-op', from: 'other', op: removed })
  await bus.removed
  other.close()
  expect(bus.ops).toEqual([{ ...removed, heard: true, arrived: true }])
  expect(said.mock.calls.filter(([kind]) => kind === 'file-op')).toEqual([])
})
test('a move the watch saw is said to every window as one seen outside, and here as one this window watched', async () => {
  await opened()
  d.files.delete(PATH)
  d.files.set('/s/Moved.md', 'diary\n')
  const ops: FileOp[] = []
  const stop = workspace.fileOps.follow((op) => void ops.push(op))
  const said = vi.spyOn(windows, 'say')
  await heardNews({
    root: ROOT,
    scan: false,
    gone: false,
    changes: [{ kind: 'renamed', from: PATH, path: '/s/Moved.md', size: 1, mtime: 1, id: 'a', dir: false }],
  })
  stop()
  const seen = { op: 'moved', from: PATH, to: '/s/Moved.md', kind: 'file', root: ROOT, into: ROOT, outside: true }
  expect(said.mock.calls.filter(([kind]) => kind === 'file-op')).toEqual([['file-op', { op: seen }]])
  expect(ops).toEqual([{ ...seen, heard: true, watched: true }])
})
test('a folder another program renamed takes along what was deleted from it (lxorb/orden-issues#3348)', async () => {
  await opened()
  d.folders.add('/s/Work')
  d.files.set('/s/Work/Plan.md', 'plan\n')
  await d.invoke('trash_item', { path: '/s/Work/Plan.md' })
  d.folders.delete('/s/Work')
  d.folders.add('/s/Job')
  const renamed = { kind: 'renamed', from: '/s/Work', path: '/s/Job', size: 0, mtime: 1, id: 'w', dir: true } as const
  await heardNews({ root: ROOT, scan: false, gone: false, changes: [renamed] })
  expect(await d.invoke('list_trash')).toEqual([{ id: 'trash-1', from: '/s/Job/Plan.md' }])
})
test.each(['modified', 'renamed'] as const)(
  'what another program wrote is told signed in too, seen as %s',
  async (kind) => {
    await opened()
    const saved: string[][] = []
    onTestFinished(links.hearSaves((path, text) => void saved.push([path, text])))
    const said = vi.spyOn(windows, 'say')
    const files = ['/s/Tasks.base', '/s/Other.md']
    for (const path of files) {
      d.files.set(path, 'status: open\n')
      const file = { path, size: 1, mtime: 1, id: 'b', dir: false }
      needPort('sync.workspace').heardOutside({
        root: ROOT,
        scan: false,
        gone: false,
        changes: [{ kind, from: `${path}.tmp`, ...file }],
      })
    }
    const told = files.map((path) => [path, 'status: open\n'])
    await vi.waitFor(() => expect(saved).toEqual(told))
    const words = said.mock.calls.flatMap(([kind, what]) => (kind === 'words' ? [[what?.path, what?.text]] : []))
    expect(words).toContainEqual(told[0])
  },
)
test('a delete the watch cannot be sure of, the disk not answering, tells nothing', async () => {
  await opened()
  const asked = d.invoke.bind(d)
  vi.spyOn(d, 'invoke').mockImplementation((command, args) =>
    args?.path === PATH || args?.root === PATH ? Promise.reject(new Error('busy')) : asked(command, args),
  )
  const bus = busHears()
  const said = vi.spyOn(windows, 'say')
  await watchSaw()
  expect(bus.ops).toEqual([])
  expect(said.mock.calls.filter(([kind]) => kind !== 'list-again')).toEqual([])
})
test('a move the watch cannot be sure of, the disk not answering where it came from, tells nothing', async () => {
  await opened()
  d.files.set('/s/Moved.md', 'diary\n')
  const asked = d.invoke.bind(d)
  vi.spyOn(d, 'invoke').mockImplementation((command, args) =>
    args?.path === PATH || args?.root === PATH ? Promise.reject(new Error('busy')) : asked(command, args),
  )
  const bus = busHears()
  await heardNews({
    root: ROOT,
    scan: false,
    gone: false,
    changes: [{ kind: 'renamed', from: PATH, path: '/s/Moved.md', size: 1, mtime: 1, id: 'a', dir: false }],
  })
  expect(bus.ops.filter((op) => op.op === 'moved')).toEqual([])
})
test.each([
  ['the watch sees it go', watchSaw],
  [
    'sync removed it',
    async () => {
      const synced = needPort('sync.workspace')
      await synced.fileGone(PATH, 'file')
      synced.heardGone(PATH)
    },
  ],
])('a note holding only words others wrote closes, not a draft, when %s', async (_, went) => {
  const note = await opened()
  note.live!.arrived([{ from: 0, to: 0, insert: 'theirs ' }])
  expect(note.dirty).toBe(true)
  d.files.delete(PATH)
  await went()
  expect(note.path).toBeNull()
  expect(workspace.tabs.some((tab) => tab.note === note)).toBe(false)
  expect(d.files.has(PATH)).toBe(false)
})
const kept = (note: NoteDoc) => ({
  path: note.path,
  onDisk: note.onDisk,
  dirty: note.dirty,
  home: note.home,
  words: note.text,
  open: workspace.tabs.some((tab) => tab.note === note),
})
const draft = { path: null, onDisk: null, dirty: true, home: 'S', words: 'diary, typed\n', open: true }
test.each([
  ['the watch sees it go', watchSaw],
  [
    'another window tells of it',
    async () => {
      const bus = busHears()
      const other = new BroadcastChannel('orden:windows')
      other.postMessage({ kind: 'file-op', from: 'other', op: removed })
      await bus.removed
      other.close()
    },
  ],
  [
    'sync removed it',
    async () => {
      const synced = needPort('sync.workspace')
      await synced.fileGone(PATH, 'file')
      synced.heardGone(PATH)
      await workspace.savingSettled()
    },
  ],
  ['a write finds it gone', () => workspace.savingSettled()],
])('a note with unsaved words whose file went outside becomes a draft that keeps them when %s', async (_, went) => {
  const note = await opened('diary, typed\n')
  d.files.delete(PATH)
  await went()
  expect(kept(note)).toEqual(draft)
  expect(d.files.has(PATH)).toBe(false)
})
async function openedLooking(typed?: string) {
  const asked = d.invoke.bind(d)
  let looks = 0
  let answer: () => void = () => undefined
  const held = new Promise<void>((go) => (answer = go))
  vi.spyOn(d, 'invoke').mockImplementation(async (command, args) => {
    const said = await asked(command, args)
    if (command === 'root_identity' && ++looks === 2) await held
    return said
  })
  const note = await opened(typed, false)
  await vi.waitFor(() => expect(looks).toBe(2))
  return { note, answer }
}
test('a write that finds the file gone while its folder is still being looked at waits for that look', async () => {
  const { note, answer } = await openedLooking('diary, typed\n')
  d.files.delete(PATH)
  const saving = workspace.savingSettled()
  await Promise.race([saving, settle()])
  answer()
  await saving
  expect(kept(note)).toEqual(draft)
})
test('a drive taken out while the folder of a note is still being looked at closes no tab', async () => {
  const { note, answer } = await openedLooking()
  d.files.delete(PATH)
  d.drive = 'another'
  const told = watchSaw()
  await Promise.race([told, settle()])
  answer()
  await told
  expect(kept(note)).toMatchObject({ path: PATH, open: true })
})
test('a merge cut short before its note went is finished at the start, links and all', async () => {
  await opened()
  const [into, index] = ['/s/Book.md', '/s/Index.md']
  const both = 'book\n\n---\n\ndiary\n'
  d.files.set(into, both)
  d.files.set(index, '[[Diary]]\n')
  localStorage.setItem(
    'orden:composing',
    JSON.stringify({ [PATH]: { from: PATH, was: wordsHash('diary\n'), to: into, says: wordsHash(both), cut: null } }),
  )
  await workspace.finishHalves()
  expect(Object.fromEntries(d.files)).toEqual({ [into]: both, [index]: '[[Book]]\n' })
  expect(workspace.tabs.some((tab) => tab.path === PATH)).toBe(false)
})
