import '../src/lib/sync-ports'
import { providePort } from '@orden/contracts'
import { beforeEach, expect, test, vi } from 'vitest'
const { Disk } = await import('./disk')
const disk = { current: new Disk() as InstanceType<typeof Disk> | null }
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => disk.current?.invoke(command, args) as Promise<T>,
})
const { workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
const { links } = await import('../src/lib/link-index/src/api')
const { CANVAS, CanvasStore } = await import('../src/lib/canvas/src/api')
await import('../src/lib/features')
const { startup } = await import('../src/lib/launch/src/api')
const ROOT = '/space'
const WORDS = '![shot](assets/abc.png) see [i](Idea.md)\n'
const DOWN = '![shot](../assets/abc.png) see [i](../Idea.md)\n'
const UP = '![shot](../../assets/abc.png) see [i](../../Idea.md)\n'
const file = (path: string) => disk.current?.files.get(`${ROOT}/${path}`)
beforeEach(async () => {
  const one = disk.current
  if (!one) throw new Error('no disk')
  one.reset()
  one.files.set(`${ROOT}/Plan.md`, WORDS)
  one.files.set(`${ROOT}/Idea.md`, '# Idea\n')
  one.files.set(`${ROOT}/assets/abc.png`, '')
  one.folders.add(`${ROOT}/assets`)
  one.folders.add(`${ROOT}/Work`)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.undone.stack = []
  await workspace.loadTree()
  void startup.shown()
  await links.build(ROOT)
  links.noteSaved(`${ROOT}/Plan.md`, WORDS)
  links.noteSaved(`${ROOT}/Idea.md`, '# Idea\n')
  links.fileAdded(['assets/abc.png'])
})
async function settled() {
  await workspace.writesSettled()
}
test('an open note moved into a folder and the move undone has its links back where they were, on disk and in the note', async () => {
  await workspace.open(`${ROOT}/Plan.md`)
  const note = workspace.active?.note
  await workspace.move(`${ROOT}/Plan.md`, `${ROOT}/Work`)
  await settled()
  expect(file('Work/Plan.md')).toBe(DOWN)
  await workspace.undoFileAction()
  await settled()
  expect(file('Plan.md')).toBe(WORDS)
  expect(note?.text).toBe(WORDS)
})
test('and the move done again rewrites them again', async () => {
  await workspace.open(`${ROOT}/Plan.md`)
  await workspace.move(`${ROOT}/Plan.md`, `${ROOT}/Work`)
  await settled()
  await workspace.undoFileAction()
  await settled()
  await workspace.redoFileAction()
  await settled()
  expect(file('Work/Plan.md')).toBe(DOWN)
  expect(workspace.active?.note.text).toBe(DOWN)
})
test('an open note inside a folder moved into another, and the move undone, has its links back', async () => {
  disk.current?.files.delete(`${ROOT}/Plan.md`)
  disk.current?.files.set(`${ROOT}/Work/Plan.md`, DOWN)
  disk.current?.folders.add(`${ROOT}/Archive`)
  await workspace.loadTree()
  links.noteSaved(`${ROOT}/Work/Plan.md`, DOWN)
  await workspace.open(`${ROOT}/Work/Plan.md`)
  const note = workspace.active?.note
  await workspace.move(`${ROOT}/Work`, `${ROOT}/Archive`)
  await settled()
  expect(file('Archive/Work/Plan.md')).toBe(UP)
  await workspace.undoFileAction()
  await settled()
  expect(file('Work/Plan.md')).toBe(DOWN)
  expect(note?.text).toBe(DOWN)
})
async function writtenOnBoard() {
  const card = (id: string, text: string) => ({ id, type: 'text' as const, text, x: 0, y: 0, width: 200, height: 80 })
  const board = JSON.stringify({ nodes: [card('a', 'see [[Idea]]'), card('b', 'Beta')], edges: [] })
  disk.current?.files.set(`${ROOT}/Board.canvas`, board)
  await workspace.loadTree()
  links.noteSaved(`${ROOT}/Board.canvas`, board)
  await workspace.openCanvas(`${ROOT}/Board.canvas`)
  const store = new CanvasStore(workspace.active!)
  store.write('b', 'Written just now')
  return store
}
test('a canvas that cannot be printed keeps no other note from having its links rewritten', async () => {
  const store = await writtenOnBoard()
  disk.current?.files.set(`${ROOT}/After.md`, 'see [[Idea]]')
  await workspace.loadTree()
  links.noteSaved(`${ROOT}/After.md`, 'see [[Idea]]')
  vi.stubGlobal('reportError', () => undefined)
  const { print } = CANVAS
  const printing = vi.spyOn(CANVAS, 'print').mockImplementation((canvas) => {
    if (canvas.nodes.some((one) => 'text' in one && one.text === 'Beta')) return print(canvas)
    throw new Error('not printed')
  })
  await workspace.rename(`${ROOT}/Idea.md`, 'Thought.md')
  await settled()
  printing.mockRestore()
  vi.unstubAllGlobals()
  store.gone()
  expect(file('After.md')).toBe('see [[Thought]]')
})
test('a merge undone leaves what was written in a canvas just before it', async () => {
  const store = await writtenOnBoard()
  await workspace.mergeInto(`${ROOT}/Idea.md`, `${ROOT}/Plan.md`)
  await settled()
  expect(file('Board.canvas')).toMatch(/\[\[Plan\]\][^]*Written just now/)
  await workspace.undoFileAction()
  await settled()
  store.gone()
  expect(file('Board.canvas')).toMatch(/\[\[Idea\]\][^]*Written just now/)
})
test.each([
  ['its picture is renamed', 'Trip.md', 'assets/abc.png', 'assets/abc.png', 'assets/new.png', 'assets/new.png'],
  ['the folder of its picture is renamed', 'Trip.md', 'assets/abc.png', 'assets', 'pix', 'pix/abc.png'],
  [
    'it goes where another of that name lies',
    'assets/Trip.md',
    'abc.png',
    'assets/Trip.md',
    'Work/',
    '../assets/abc.png',
  ],
])('a note with a cover and no link still shows it once %s', async (_how, note, cover, from, to, after) => {
  const words = (said: string) => `---\ncover: ${said}\n---\nWords\n`
  disk.current?.files.set(`${ROOT}/${note}`, words(cover))
  disk.current?.files.set(`${ROOT}/Work/abc.png`, 'another')
  await workspace.loadTree()
  links.noteSaved(`${ROOT}/${note}`, words(cover))
  links.fileAdded(['assets/abc.png', 'Work/abc.png'])
  if (note === from) await workspace.move(`${ROOT}/${from}`, `${ROOT}/Work`)
  else await workspace.rename(`${ROOT}/${from}`, to.replace('assets/', ''))
  await settled()
  expect(file(note === from ? 'Work/Trip.md' : note)).toBe(words(after))
})
