import { providePort } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { Disk, memoryStorage } from '../../../../test/disk'

const disk = new Disk()
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => disk.invoke(command, args) as Promise<T>,
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../src/api')
const { links } = await import('../../link-index/src/api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
const FILES = {
  '/s/a.md': 'a [[b]]\n',
  '/s/b.md': 'b [[a]] [[Trip/x]] [[Nest/one]]\n',
  '/s/Trip/x.md': 'x [[y]] [[a]]\n',
  '/s/Trip/In/y.md': 'y\n',
  '/s/Work/w.md': 'w\n',
  '/s/Nest/Nest.md': 'nest\n',
  '/s/Nest/one.md': 'one\n',
  '/s/.kept/k.md': 'k\n',
  '/t/t.md': 't\n',
}
const moves: string[] = []
workspace.fileOps.follow((op) => {
  if (op.op === 'moved') moves.push(`${op.kind} ${op.from} > ${op.to}`)
})
async function shows(space: string) {
  workspace.activeSpaceId = space
  await workspace.loadTree()
}
const world = () => JSON.stringify([...disk.files].sort())
const turned = (one: string) => one.replace(/^(\S+) (.+) > (.+)$/, '$1 $3 > $2')
const changes: Record<string, () => Promise<unknown>> = {
  'a note renamed': () => workspace.rename('/s/a.md', 'c.md'),
  'a folder renamed': () => workspace.rename('/s/Trip', 'Tour'),
  'a hidden folder renamed': () => workspace.rename('/s/.kept', '.put'),
  'a folder moved': () => workspace.move('/s/Trip', '/s/Work'),
  'a folder moved to another space': () => workspace.move('/s/Trip', '/t', undefined, true),
  'a note and a folder moved': () => workspace.moveMany(['/s/a.md', '/s/Trip'], '/s/Work', false, true),
  'a note moved out of a nest': () => workspace.move('/s/Nest/one.md', '/s'),
  'a note made inside another': () => workspace.createInside('/s/a.md'),
  'a note deleted out of a nest': () => workspace.remove('/s/Nest/one.md', false),
  'a note and a folder deleted': () => workspace.removeMany(['/s/a.md', '/s/Trip'], true),
}
const both = Object.keys(changes).flatMap((name) => [
  [name, 'S'],
  [name, 'T'],
])
async function fresh() {
  await workspace.writesSettled()
  disk.reset()
  for (const [path, words] of Object.entries(FILES)) {
    disk.files.set(path, words)
    disk.folders.add(path.slice(0, path.lastIndexOf('/')))
  }
  workspace.changeSpaces(() => ['S', 'T'].map((id) => ({ id, name: id, root: `/${id.toLowerCase()}` })))
  await shows('S')
  await links.build('/s')
}
test.each(both)('%s goes back whole and is done again whole, with space %s open', async (name, open) => {
  await fresh()
  const before = world()
  moves.length = 0
  await changes[name]?.()
  const after = world()
  const went = moves.splice(0)
  expect(after).not.toBe(before)
  await shows(open)
  await workspace.undoFileAction()
  expect(world()).toBe(before)
  expect(moves.splice(0)).toEqual(went.map(turned).reverse())
  await workspace.redoFileAction()
  expect(world()).toBe(after)
  expect(moves).toEqual(went)
})
test('a note written in since keeps what was written, and every link in it leads to where the note is', async () => {
  await fresh()
  await workspace.move('/s/Nest/one.md', '/s/Work')
  const since = `${disk.files.get('/s/b.md')}typed since, [[Work/one]]\n`
  disk.files.set('/s/b.md', since)
  await links.build('/s')
  await workspace.undoFileAction()
  expect(disk.files.get('/s/b.md')).toBe(`${FILES['/s/b.md']}typed since, [[Nest/one]]\n`)
})
test('a link leads to the note also where another device renamed the folder it goes back to', async () => {
  await fresh()
  await workspace.move('/s/Trip/x.md', '/s/Work')
  await workspace.undone.moved('/s/Trip', '/s/Tour')
  await workspace.undoFileAction()
  expect([...disk.files.keys()]).toContain('/s/Tour/x.md')
  expect(disk.files.get('/s/b.md')).toBe('b [[a]] [[Tour/x]] [[Nest/one]]\n')
})
