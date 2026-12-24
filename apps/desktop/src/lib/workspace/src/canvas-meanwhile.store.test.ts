import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { describe, expect, onTestFinished, test, vi } from 'vitest'
import { type Canvas, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import type { Absent } from '../../platform/src/api'

const { Disk } = await import('../../../../test/disk')
const d = new Disk()
const versions: string[] = []
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'snapshot_note') versions.push(String(args?.content))
    return (command === 'list_snapshots' ? Promise.resolve([]) : d.invoke(command, args)) as Promise<T>
  },
})
const { workspace, acrossStarting } = await import('./api')
const { CANVAS, CanvasStore } = await import('../../canvas/src/api')
const { PagesStore } = await import('../../pages/src/store.svelte')
const { surfacesToWords } = await import('../../parting/src/api')
const { unsavedAmong } = await import('./closing-unsaved')
type Workspaced = Parameters<typeof workspace.fileWentFrom>[0]
const across = await (await acrossStarting()).startAcross()
const ROOT = '/s'
const PATH = `${ROOT}/Board.canvas`
const card = (id: string, text: string, x = 0) => ({ id, type: 'text' as const, text, x, y: 0, width: 200, height: 80 })
const START: Canvas = readCanvas(JSON.stringify({ nodes: [card('a', 'Alpha'), card('b', 'Beta', 300)], edges: [] }))
const changed = (change: (nodes: Canvas['nodes']) => Canvas['nodes'], at: number) =>
  writeCanvas(stamped(START, { ...START, nodes: change(START.nodes) }, at))
const text = (id: string, words: string) => (nodes: Canvas['nodes']) =>
  nodes.map((one) => (one.id === id ? { ...one, text: words } : one))
async function meanwhile(open: (path: string) => Promise<unknown>, mine: string, theirs: string) {
  d.reset()
  versions.length = 0
  d.folders.add(ROOT)
  d.files.set(PATH, writeCanvas(START))
  workspace.changeSpaces(() => [{ id: 'S', name: 's', root: ROOT }])
  workspace.activeSpaceId = 'S'
  workspace.tabs = []
  await workspace.loadTree()
  await open(PATH)
  const note = workspace.active!.note
  note.replace(mine)
  d.files.set(PATH, theirs)
  await across.wroteHere(PATH)
  const held = note.text
  await workspace.savingSettled()
  await workspace.writesSettled()
  return { held, file: d.files.get(PATH) ?? '' }
}
const MINE = changed(text('a', 'Alpha mine'), 2000)
const cases: [string, string, string[]][] = [
  ['the same card', changed(text('a', 'Their Alpha'), 1000), ['Beta', 'Their Alpha mine']],
  [
    'the same card by a program that writes no times',
    JSON.stringify({ nodes: [card('a', 'Their Alpha'), card('b', 'Beta', 300)], edges: [] }),
    ['Beta', 'Their Alpha mine'],
  ],
  [
    'the same card made a frame',
    changed((nodes) => nodes.map((one) => (one.id === 'a' ? { ...one, type: 'group', label: '' } : one)), 1000),
    ['Alpha mine', 'Beta'],
  ],
  ['another card', changed(text('b', 'Beta theirs'), 1000), ['Alpha mine', 'Beta theirs']],
  ['a card added', changed((nodes) => [...nodes, card('c', 'Gamma', 600)], 1000), ['Alpha mine', 'Beta', 'Gamma']],
  ['the changed card deleted', changed((nodes) => nodes.filter((one) => one.id !== 'a'), 1000), ['Alpha mine', 'Beta']],
  [
    'the cards reordered',
    JSON.stringify({ nodes: [card('b', 'Beta', 300), card('a', 'Alpha')], edges: [] }, null, '\t'),
    ['Alpha mine', 'Beta'],
  ],
]
const openings: [string, (path: string) => Promise<unknown>][] = [
  ['opened as a canvas', (path) => workspace.openCanvas(path)],
  ['opened as a note', (path) => workspace.open(path)],
]
const goings: [string, (note: Workspaced) => void][] = [
  ['in another window', () => workspace.keepUnsavedUnder(PATH)],
  ['with its folder', () => workspace.keepUnsavedUnder(ROOT)],
  ['under a write', (note) => workspace.fileWentFrom(note, {} as Absent)],
]
test.each(goings)('a canvas drawn on a moment before its file was deleted %s stays as a draft', async (_, goes) => {
  await meanwhile((path) => workspace.openCanvas(path), writeCanvas(START), writeCanvas(START))
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  store.edit((canvas) => ({ ...canvas, nodes: text('a', 'Drawn just now')(canvas.nodes) }))
  goes(tab.note)
  expect(workspace.tabs).toContain(tab)
  expect([tab.path, tab.note.text.includes('Drawn just now')]).toEqual([null, true])
  store.gone()
})
test('what is written in a card without a rest is in its file as soon as what is written in a note is in its own', async () => {
  await meanwhile((path) => workspace.openCanvas(path), writeCanvas(START), writeCanvas(START))
  const store = new CanvasStore(workspace.active!)
  const beside = `${ROOT}/Beside.md`
  d.files.set(beside, '')
  await workspace.open(beside)
  const { note } = workspace.active!
  let words = ''
  const typing = () => {
    words += 'more '
    store.write('a', words)
    note.replace(words)
    expect(d.files.get(beside)).toContain('more')
  }
  await vi.waitFor(typing, { interval: 50, timeout: 5000 }).finally(() => store.gone())
  expect(d.files.get(PATH)).toContain(d.files.get(beside))
  await workspace.savingSettled()
  await workspace.writesSettled()
})
function unprinted(times: number) {
  const { runs } = CANVAS
  let refused = 0
  vi.stubGlobal('reportError', () => undefined)
  const printing = vi.spyOn(CANVAS, 'runs').mockImplementation((canvas) => {
    if (refused === times || !canvas.nodes.some((one) => 'text' in one && one.text === 'Kept')) return runs(canvas)
    refused++
    throw new Error('not printed')
  })
  onTestFinished(() => {
    printing.mockRestore()
    vi.unstubAllGlobals()
  })
  return () => refused
}
test('a canvas that could not be printed once is still owed, and its words reach the file with no further change', async () => {
  await meanwhile((path) => workspace.openCanvas(path), writeCanvas(START), writeCanvas(START))
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  const refused = unprinted(1)
  store.write('a', 'Kept')
  await vi.waitFor(() => expect(d.files.get(PATH)).toContain('Kept'), { interval: 50, timeout: 8000 })
  store.gone()
  expect([refused(), tab.note.dirty]).toEqual([1, false])
}, 12_000)
test('a canvas that cannot be printed keeps its tab when its file goes', async () => {
  await meanwhile((path) => workspace.openCanvas(path), writeCanvas(START), writeCanvas(START))
  const tab = workspace.active!
  const store = new CanvasStore(tab)
  const refused = unprinted(1)
  store.write('a', 'Kept')
  workspace.fileWentFrom(tab.note, {} as Absent)
  expect([refused(), tab.path, workspace.tabs.includes(tab)]).toEqual([1, null, true])
  store.gone()
  expect(tab.note.text).toContain('Kept')
})
test('a canvas draft is asked about as soon as something is on it, and never for being opened', async () => {
  await meanwhile((path) => workspace.openCanvas(path), writeCanvas(START), writeCanvas(START))
  for (const open of [() => workspace.newCanvas(), () => workspace.newPages()]) {
    await open()
    const tab = workspace.active!
    const store = tab.kind === 'pages' ? new PagesStore(tab) : new CanvasStore(tab)
    const asked = () => unsavedAmong([tab], workspace.tabs).length
    store.plane.follow()
    surfacesToWords()
    await workspace.savingSettled()
    expect([tab.path, tab.note.dirty, asked()]).toEqual([null, false, 0])
    store.edit((canvas) => ({ ...canvas, nodes: [...canvas.nodes, card('n', 'First')] }))
    expect(asked()).toBe(1)
    store.gone()
    expect(asked()).toBe(1)
  }
})
describe.each(openings)('a canvas %s, with an unsaved change, changed on disk meanwhile', (_, open) => {
  test.each(cases)('(%s) holds what both drew, and a version holds the other', async (_, theirs, cards) => {
    const { held, file } = await meanwhile(open, MINE, theirs)
    const nodes = (JSON.parse(file) as { nodes: { text: string }[] }).nodes
    expect(nodes.map((one) => one.text).sort()).toEqual(cards)
    expect(held).toBe(file)
    expect(versions).toContain(theirs)
  })
})
