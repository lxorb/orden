import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { beforeEach, expect, test } from 'vitest'

const { Disk } = await import('../../../../test/disk')
const d = new Disk()
const stuck = new Set<string>()
let first: ((to: string) => Promise<unknown>) | null = null
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'rename_note' && stuck.has(String(args?.from))) throw new Error('used by another program')
    if (command === 'copy_path') await first?.(String(args?.to))
    return (await d.invoke(command, args)) as T
  },
})
const { acrossStarting, failed, workspace } = await import('./api')
await (await acrossStarting()).startAcross()
const ROOT = '/spaces/One'
const names = () => [...d.files.keys()].map((path) => path.slice(ROOT.length + 1)).sort()
const settled = () => workspace.undone.turn(() => Promise.resolve())
beforeEach(async () => {
  await workspace.writesSettled()
  failed.dismiss()
  stuck.clear()
  first = null
  d.reset()
  d.folders.add(ROOT)
  for (const one of ['a', 'b', 'c', 'x']) d.files.set(`${ROOT}/${one}.md`, `# ${one}\n`)
  workspace.undone.stack = []
  workspace.undone.ahead = []
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ROOT }])
  workspace.activeSpaceId = 'one'
  await workspace.loadTree()
  await workspace.undone.batch(async () => {
    for (const one of ['a', 'b', 'c']) await workspace.rename(`${ROOT}/${one}.md`, `${one}2.md`)
  })
  await workspace.rename(`${ROOT}/x.md`, 'x2.md')
  await workspace.undoFileAction()
})
async function redonePartWay() {
  await workspace.undoFileAction()
  stuck.add(`${ROOT}/b.md`)
  await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b.md', 'c.md', 'x.md'])
}
test('Retry after a redo that stopped part way does what is left, and the redo after it is still there', async () => {
  await redonePartWay()
  failed.again()
  await settled()
  expect(names()).toEqual(['a2.md', 'b.md', 'c.md', 'x.md'])
  stuck.clear()
  failed.again()
  await settled()
  expect(names()).toEqual(['a2.md', 'b2.md', 'c2.md', 'x.md'])
  await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b2.md', 'c2.md', 'x2.md'])
  expect(workspace.undone.canRedo).toBe(false)
})
test('undo after a redo that stopped part way takes back what it did', async () => {
  await redonePartWay()
  await workspace.undoFileAction()
  expect(names()).toEqual(['a.md', 'b.md', 'c.md', 'x.md'])
  stuck.clear()
  for (let press = 0; press < 3; press++) await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b2.md', 'c2.md', 'x2.md'])
})
test('Skip after a redo that stopped part way lets go of what is left and keeps the redo after it', async () => {
  await redonePartWay()
  failed.giveUp()
  await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b.md', 'c.md', 'x2.md'])
})
test('a copy that cannot be made leaves the row of what came there first, and none where nothing lies', async () => {
  const [note, copy] = [`${ROOT}/x.md`, `${ROOT}/Box/x.md`]
  d.folders.add(`${ROOT}/Box`)
  first = async () => Promise.reject(new Error('no room'))
  await workspace.copyMany([note], `${ROOT}/Box`)
  expect(workspace.entryAt(copy)).toBeNull()
  first = async (to) => {
    d.files.set(to, 'another\n')
    await workspace.loadTree()
  }
  await workspace.copyMany([note], `${ROOT}/Box`)
  expect([d.files.get(copy), workspace.entryAt(copy)?.name]).toEqual(['another\n', 'x.md'])
  await workspace.duplicateMany([note])
  expect(workspace.entryAt(`${ROOT}/x copy.md`)?.name).toBe('x copy.md')
  d.files.set(`${ROOT}/Trip/own.md`, 'own\n')
  first = (to) => Promise.resolve(d.files.set(`${to}/another.md`, 'another\n'))
  await workspace.copyMany([`${ROOT}/Trip`], `${ROOT}/Box`)
  expect(workspace.entryAt(`${ROOT}/Box/Trip`)?.children.map(({ name }) => name)).toEqual(['another.md'])
})
test('something new after a redo that stopped part way leaves nothing to redo', async () => {
  await redonePartWay()
  await workspace.rename(`${ROOT}/c.md`, 'new.md')
  expect(workspace.undone.canRedo).toBe(false)
})
test('a move is done once the file is there, though the note left alone in its folder will not go up', async () => {
  for (const one of ['Trip', 'd']) d.files.set(`${ROOT}/Trip/${one}.md`, `# ${one}\n`)
  await workspace.loadTree()
  stuck.add(`${ROOT}/Trip/Trip.md`)
  expect(await workspace.moveMany([`${ROOT}/Trip/d.md`], ROOT, false, true)).toBe(true)
  expect(names()).toEqual(expect.arrayContaining(['Trip/Trip.md', 'd.md']))
  await workspace.undoFileAction()
  expect(names()).toContain('Trip/d.md')
  await workspace.redoFileAction()
  expect(names()).toContain('d.md')
  expect(workspace.undone.canRedo).toBe(false)
})
test('what an undo that stopped part way took back can be redone, before and after Retry', async () => {
  stuck.add(`${ROOT}/a2.md`)
  await workspace.undoFileAction()
  expect(names()).toEqual(['a2.md', 'b.md', 'c.md', 'x.md'])
  await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b2.md', 'c2.md', 'x.md'])
  await workspace.undoFileAction()
  stuck.clear()
  await workspace.undoFileAction()
  expect(names()).toEqual(['a.md', 'b.md', 'c.md', 'x.md'])
  for (let press = 0; press < 3; press++) await workspace.redoFileAction()
  expect(names()).toEqual(['a2.md', 'b2.md', 'c2.md', 'x2.md'])
})
