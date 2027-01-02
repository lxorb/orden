import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === 'trash_item') await new Promise((go) => setTimeout(go, 40))
      return disk.invoke(command, args)
    },
  }),
)
disk.spaces = ['/s']
const { workspace } = await import('./workspace.svelte')
const NOTES = Array.from({ length: 30 }, (_, at) => `/s/Big/n${String(at)}.md`)
beforeEach(async () => {
  await workspace.writesSettled()
  disk.reset()
  disk.folders.add('/s').add('/s/Big')
  for (const path of NOTES) disk.files.set(path, `# ${path}\n`)
  disk.files.set('/s/keep.md', 'plain words\n')
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  workspace.undone.stack = []
  workspace.undone.ahead = []
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: '/s' }])
  workspace.activeSpaceId = 'S'
  await workspace.loadTree()
})
const back = () => NOTES.every((path) => disk.files.get(path) === `# ${path}\n`)
test('Ctrl+Z pressed right after a folder delete starts puts the folder back, and leaves the step before it alone', async () => {
  await workspace.rename('/s/keep.md', 'kept.md')
  const deleting = workspace.remove('/s/Big', true)
  const undoing = workspace.undoFileAction()
  await Promise.all([deleting, undoing])
  expect(back()).toBe(true)
  expect(disk.files.has('/s/kept.md')).toBe(true)
  expect(workspace.undone.stack.map((one) => one.kind)).toEqual(['rename'])
})
test('a burst of Ctrl+Z and Ctrl+Shift+Z ends where the last press says, with every note once', async () => {
  const going = [
    workspace.remove('/s/Big', true),
    workspace.undoFileAction(),
    workspace.redoFileAction(),
    workspace.undoFileAction(),
    workspace.undoFileAction(),
    workspace.redoFileAction(),
    workspace.undoFileAction(),
  ]
  await Promise.all(going)
  expect(back()).toBe(true)
  expect([...disk.files.keys()].filter((path) => / \d+\.md$/.test(path))).toEqual([])
  expect(workspace.undone.ahead.map((one) => one.kind)).toEqual(['delete'])
})
test('a delete takes the note that was there when it was asked for, where it is by then, never one that has its name since', async () => {
  const [a, b, c] = NOTES as [string, string, string]
  await Promise.all([workspace.rename(a, 'was-a.md'), workspace.rename(b, 'n0.md'), workspace.remove(a, false)])
  expect([disk.files.has('/s/Big/was-a.md'), disk.files.get(a)]).toEqual([false, `# ${b}\n`])
  const waiting = vi.spyOn(workspace, 'savedUnder').mockImplementation(async () => {
    disk.files.set('/s/Big/moved.md', disk.files.get(c)!)
    await workspace.fileMoved(c, '/s/Big/moved.md', 'file')
    disk.files.set(c, 'another note\n')
  })
  await workspace.remove(c, false)
  waiting.mockRestore()
  expect(disk.files.get(c)).toBe('another note\n')
  expect(disk.files.has('/s/Big/moved.md')).toBe(false)
})
test('two things done at once are two steps to undo', async () => {
  await Promise.all([workspace.remove('/s/Big', true), workspace.rename('/s/keep.md', 'kept.md')])
  expect(workspace.undone.stack.map((one) => one.kind)).toEqual(['delete', 'rename'])
  await workspace.undoFileAction()
  expect(disk.files.has('/s/keep.md')).toBe(true)
  expect(disk.folders.has('/s/Big')).toBe(false)
})
test('an undone delete puts the strip back as it was, and the front unless another tab was chosen since (lxorb/orden-issues#2388)', async () => {
  const strip = () => [workspace.active?.path, ...workspace.tabs.map((tab) => tab.path)]
  const front = (path: string) => (workspace.activeTabId = workspace.tabs.find((tab) => tab.path === path)?.id ?? null)
  const [a, b, c] = NOTES as [string, string, string]
  await workspace.openEntry(a)
  const place = { doc: workspace.active!.note.live!.text, caret: 3, top: { line: 0, lift: 0 }, folds: [] }
  workspace.seen(workspace.active!, place)
  await workspace.remove('/s/Big', true)
  expect(strip()).toEqual([undefined])
  await workspace.undoFileAction()
  expect(strip()).toEqual([a, a])
  expect(workspace.placeOf(workspace.active!)?.caret).toBe(3)
  await workspace.openEntry(b)
  await workspace.openEntry(c)
  await workspace.openEntry('/s/keep.md')
  front(a)
  const was = strip()
  await workspace.removeMany([a, b], true)
  await workspace.undoFileAction()
  expect(strip()).toEqual(was)
  await workspace.remove(a, false)
  front(c)
  await workspace.undoFileAction()
  expect(strip()).toEqual([c, ...was.slice(1)])
})
test('an undo shows in the tree the moment it is pressed, before its turn comes (lxorb/orden-issues#1957)', async () => {
  await workspace.remove('/s/Big', true)
  expect(workspace.entryAt('/s/Big')).toBeNull()
  const undoing = workspace.undoFileAction()
  expect(workspace.entryAt('/s/Big')?.is_dir).toBe(true)
  await undoing
  expect(back()).toBe(true)
  await workspace.rename('/s/keep.md', 'kept.md')
  const again = workspace.undoFileAction()
  expect(workspace.entryAt('/s/keep.md')).not.toBeNull()
  expect(workspace.entryAt('/s/kept.md')).toBeNull()
  await again
  expect(disk.files.has('/s/keep.md')).toBe(true)
})
test('an undo that will not go puts the tree back as it is on the disk', async () => {
  workspace.undone.record({ kind: 'delete', path: '/s/gone.pdf', content: '' })
  const undoing = workspace.undoFileAction()
  expect(workspace.entryAt('/s/gone.pdf')).not.toBeNull()
  await undoing
  expect(workspace.entryAt('/s/gone.pdf')).toBeNull()
})
