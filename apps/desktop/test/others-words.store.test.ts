import '../src/lib/sync-ports'
import { needPort, providePort } from '@orden/contracts'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
const { Disk } = await import('./disk')
const disk = new Disk()
const { files } = disk
const atWriting: [string, boolean][] = []
let full = false
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'copy_path') atWriting.push([String(args?.to), carried(String(args?.to))])
    if (command === 'copy_path' && full) return Promise.reject<T>(new Error('no room'))
    return disk.invoke(command, args) as Promise<T>
  },
})
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { othersWords, reachedAs } = await import('../src/lib/sharing/src/api')
const { hearWrites } = await import('../src/lib/file-writes/src/api')
const { prompt } = await import('../src/lib/ui-kit/src/api')
const carried = (path: string) => needPort('sync.workspace').carried(path)
const KEY = 'orden:words-carried'
const marks = (...paths: string[]) => localStorage.setItem(KEY, JSON.stringify(paths))
const reach = (...paths: string[]) => paths.map((path) => [files.has(path), reachedAs(path)])
const THEIRS = [true, 'note']
const OWN = [true, null]

beforeEach(async () => {
  await workspace.writesSettled()
  disk.reset()
  for (const folder of ['/s', '/t', '/s/Trip']) disk.folders.add(folder)
  files.set('/s/Theirs.md', '# One\n\n## Two\n\ntheirs\n')
  files.set('/s/Trip/Trip.md', 'theirs\n')
  files.set('/s/Trip/Own.md', 'own\n')
  workspace.tabs = []
  workspace.undone.stack = []
  workspace.changeSpaces(() => [
    { id: 'S', name: 's', root: '/s' },
    { id: 'T', name: 't', root: '/t' },
  ])
  workspace.activeSpaceId = 'S'
  marks('/s/Theirs.md', '/s/Trip/Trip.md')
  await workspace.loadTree()
  atWriting.length = 0
})
test('a copy is known as what others wrote before it lies on the disk, also under the name its folder gives it', async () => {
  await workspace.copyMany(['/s/Theirs.md'], '/t', true)
  await workspace.duplicateMany(['/s/Trip'], true)
  expect(atWriting).toEqual([
    ['/t/Theirs.md', true],
    ['/s/Trip copy', false],
  ])
  expect(reach('/t/Theirs.md', '/s/Trip copy/Trip copy.md', '/s/Trip copy/Own.md')).toEqual([THEIRS, THEIRS, OWN])
  expect(JSON.parse(localStorage.getItem(KEY) ?? '')).toHaveLength(4)
})
test('a copy that could not be made leaves no mark', async () => {
  const before = localStorage.getItem(KEY)
  full = true
  await workspace.copyMany(['/s/Theirs.md'], '/t', true)
  full = false
  expect([files.has('/t/Theirs.md'), localStorage.getItem(KEY)]).toEqual([false, before])
})
test('a copy done again where a note of others lies by then leaves that note theirs', async () => {
  files.set('/s/Own.md', 'own\n')
  await workspace.copyMany(['/s/Own.md'], '/t', true)
  await workspace.undoFileAction()
  files.set('/t/Own.md', 'theirs\n')
  othersWords.brought('/t/Own.md')
  await workspace.redoFileAction()
  expect([files.get('/t/Own.md'), reachedAs('/t/Own.md')]).toEqual(['theirs\n', 'note'])
})
test('a note split off is known as theirs when sync is told of it', async () => {
  const told: [string, boolean][] = []
  const stop = hearWrites({
    there: (path) => Promise.resolve(files.has(path)),
    made: (path) => Promise.resolve(void told.push([path, carried(path)])),
    wrote: () => undefined,
  })
  onTestFinished(stop)
  await workspace.open('/s/Theirs.md')
  await workspace.splitAtCaret('# One\n\n'.length)
  expect(told).toEqual([['/s/Two.md', true]])
})
test('one’s own copy of a note others share holds their words, from the disk or from a tab alone', async () => {
  const says = vi.spyOn(prompt, 'confirm').mockResolvedValue(true)
  await workspace.open('/s/Theirs.md')
  const note = workspace.active!.note
  await workspace.copyOwn(note, '/t')
  await workspace.open('/s/Trip/Own.md')
  await workspace.copyOwn(workspace.active!.note, '/t')
  const shared = { path: null, name: 'Shared', kind: 'note', text: 'theirs\n', shared: 'x1' }
  await workspace.copyOwn(shared as unknown as typeof note, '/t')
  says.mockRestore()
  expect(reach('/t/Theirs.md', '/t/Own.md', '/t/Shared.md')).toEqual([THEIRS, OWN, THEIRS])
})
test('the mark goes along with a move, a deletion and a space in the trash, and with what undoes each', async () => {
  await workspace.moveMany(['/s/Theirs.md'], '/t', false, true)
  expect(reach('/s/Theirs.md', '/t/Theirs.md')).toEqual([[false, null], THEIRS])
  await workspace.undoFileAction()
  expect(reach('/s/Theirs.md')).toEqual([THEIRS])
  await workspace.removeMany(['/s/Trip'], true)
  expect(reach('/s/Trip/Trip.md')).toEqual([[false, null]])
  await workspace.undoFileAction()
  expect(reach('/s/Trip/Trip.md', '/s/Trip/Own.md')).toEqual([THEIRS, OWN])
  await workspace.fileGone('/s', 'space', 'b9')
  expect(reachedAs('/s/Theirs.md')).toBe(null)
  await workspace.spaceCameBack('/s', '/s', 'b9')
  expect(reachedAs('/s/Theirs.md')).toBe('note')
})
