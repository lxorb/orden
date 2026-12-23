import { beforeEach, expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'

const d = new Disk()
let stuck = ''
function copied(from: string, to: string) {
  const under = [...d.files].filter(([one]) => one === from || one.startsWith(`${from}/`))
  if (!under.length) throw new Error('nothing is there')
  for (const [one, words] of under) d.files.set(to + one.slice(from.length), words)
}
async function invoke(command: string, args: Record<string, unknown> = {}) {
  const path = String(args.path)
  if (command === 'trash_item' && path === stuck) throw new Error('in use')
  if (command === 'trash_item' && !d.files.has(path)) {
    const under = [...d.files.keys()].filter((one) => args.kind === 'folder' && one.startsWith(`${path}/`))
    if (!under.length) throw new Error('nothing is there')
    for (const one of under) d.files.delete(one)
    return { id: path }
  }
  if (command === 'copy_path') {
    copied(String(args.from), String(args.to))
    return
  }
  if (command === 'explorer_clashes') return []
  if (command === 'explorer_transfer') {
    const to = (from: string) => `/out/${from.split('/').pop()}`
    const done = (args.sources as string[]).map((from) => ({ from, to: to(from), stayed: true }))
    for (const one of done) copied(one.from, one.to)
    return { done, replaced: [], skipped: [], failed: [], cancelled: false }
  }
  return d.invoke(command, args)
}
vi.stubGlobal('window', {
  __TAURI_INTERNALS__: { invoke },
  __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'linux' },
})
vi.stubGlobal('localStorage', memoryStorage())
const { fileClipboard, notices, workspace } = await import('../../workspace/src/api')
const { carry, trash } = await import('./changes')
const { modes } = await import('../../modes/src/api')
const { failed } = await notices()
modes.set('confirmCopy', false)
const HIDDEN = '/s/.env'
const LATE = '/s/Deep/Down/late.txt'
const ELSEWHERE = '/t/two.md'
const GONE = '/s/gone.md'
const MIXED = [HIDDEN, LATE, GONE, ELSEWHERE]
const view = (path: string) =>
  ({ listing: { path, entries: [], refused: [] }, tell: vi.fn(), reload: vi.fn() }) as never
const names = () => [...d.files.keys()].sort()
beforeEach(async () => {
  await workspace.writesSettled()
  d.reset()
  stuck = ''
  failed.dismiss()
  for (const folder of ['/s', '/s/Box', '/t', '/t/Box', '/u']) d.folders.add(folder)
  for (const path of [HIDDEN, GONE, ELSEWHERE, '/s/top.md', '/t/Box/in.md']) d.files.set(path, `the words of ${path}`)
  workspace.undone.stack = []
  workspace.changeSpaces(() => ['s', 't', 'u'].map((name) => ({ id: name, name, root: `/${name}` })))
  workspace.activeSpaceId = 's'
  await workspace.loadTree()
  d.files.set(LATE, 'came later')
  d.files.delete(GONE)
})
test('delete takes every file that is on the disk, and says one was left', async () => {
  await trash(view('/s'), [...MIXED, '/t/Box'], true)
  expect(names()).toEqual(['/s/top.md'])
  expect(failed.now?.words).toBe('Not done')
})
test('copy, paste and duplicate make a copy of every file that is on the disk, and say one was left', async () => {
  const before = names()
  await carry(view('/t/Box'), MIXED, '/t/Box', 'copy', { asked: true })
  expect(names()).toEqual([...before, '/t/Box/.env', '/t/Box/late.txt', '/t/Box/two.md'].sort())
  expect(failed.now?.words).toBe('Not done')
  failed.dismiss()
  fileClipboard.hold([ELSEWHERE, GONE], false)
  await fileClipboard.paste('/u')
  expect(names()).toContain('/u/two.md')
  expect(failed.now?.words).toBe('Not done')
  await workspace.duplicateMany([ELSEWHERE], true)
  expect(names()).toContain('/t/two copy.md')
})
test('a copy made again after an undo is made from the disk, and one whose source went is said', async () => {
  await workspace.copyMany([ELSEWHERE, '/t/Box'], '/u', true)
  await workspace.undoFileAction()
  expect(names().filter((one) => one.startsWith('/u'))).toEqual([])
  d.files.delete(ELSEWHERE)
  await workspace.redoFileAction()
  expect(names().filter((one) => one.startsWith('/u'))).toEqual(['/u/Box/in.md'])
  expect(failed.now?.words).toBe('Not done')
})
test('a move out of a space leaves one copy, and what could not be taken away is said and stays held', async () => {
  stuck = '/s/top.md'
  const left = await carry(null, [ELSEWHERE, stuck], '/out', 'move', { asked: true })
  expect(names()).toEqual([HIDDEN, LATE, '/out/top.md', '/out/two.md', '/s/top.md', '/t/Box/in.md'].sort())
  expect(left).toEqual([stuck])
  expect(failed.now?.words).toBe('Not done')
})
test('a folder of a space not in front is moved and renamed as the folder it is', async () => {
  const told: unknown[] = []
  const deaf = workspace.fileOps.follow((op) => told.push([op.op, op.kind]))
  await workspace.moveMany(['/t/Box'], '/u', false, true)
  await workspace.rename('/u/Box', 'Crate')
  deaf()
  expect(names()).toContain('/u/Crate/in.md')
  expect(told).toEqual([
    ['moved', 'folder'],
    ['moved', 'folder'],
  ])
})
