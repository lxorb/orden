import '../../sync-ports'
import { providePort } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'
import { type Canvas, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-merge'

const { Disk, memoryStorage } = await import('../../../../test/disk')
const d = new Disk()
const versions: string[] = []
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) => {
    if (command === 'snapshot_note') versions.push(String(args?.content))
    return (command === 'list_snapshots' ? Promise.resolve([]) : d.invoke(command, args)) as Promise<T>
  },
})
vi.stubGlobal('localStorage', memoryStorage())
const { workspace, acrossStarting } = await import('./api')
const across = await (await acrossStarting()).startAcross()
const ROOT = '/s'
const PATH = `${ROOT}/Board.canvas`
const card = (id: string, text: string, x = 0) => ({ id, type: 'text' as const, text, x, y: 0, width: 200, height: 80 })
const START: Canvas = readCanvas(JSON.stringify({ nodes: [card('a', 'Alpha'), card('b', 'Beta', 300)], edges: [] }))
const changed = (change: (nodes: Canvas['nodes']) => Canvas['nodes'], at: number) =>
  writeCanvas(stamped(START, { ...START, nodes: change(START.nodes.map((one) => ({ ...one }))) }, at))
const text = (id: string, words: string) => (nodes: Canvas['nodes']) =>
  nodes.map((one) => (one.id === id ? { ...one, text: words } : one))
const parses = (words: string) => {
  try {
    JSON.parse(words)
    return true
  } catch {
    return false
  }
}
async function meanwhile(open: (path: string) => Promise<unknown>, mine: string, theirs: string) {
  d.reset()
  versions.length = 0
  d.folders.add(ROOT)
  d.files.set(PATH, writeCanvas(START))
  workspace.spaces = [{ id: 'S', name: 's', root: ROOT }]
  workspace.activeSpaceId = 'S'
  workspace.tabs = []
  await workspace.loadTree()
  await open(PATH)
  const note = workspace.active!.note
  note.replace(mine)
  d.files.set(PATH, theirs)
  across.wroteHere(PATH)
  await across.heardSoFar()
  const held = note.text
  await workspace.savingSettled()
  await workspace.writesSettled()
  return { held, file: d.files.get(PATH) ?? '' }
}
const MINE = changed(text('a', 'Alpha mine'), 2000)
const cases: [string, string, string][] = [
  ['the same card', MINE, changed(text('a', 'Alpha theirs'), 1000)],
  ['another card', MINE, changed(text('b', 'Beta theirs'), 1000)],
  ['a card added', MINE, changed((nodes) => [...nodes, card('c', 'Gamma', 600)], 1000)],
  ['the changed card deleted', MINE, changed((nodes) => nodes.filter((one) => one.id !== 'a'), 1000)],
  [
    'the cards reordered',
    MINE,
    JSON.stringify({ nodes: [card('b', 'Beta', 300), card('a', 'Alpha')], edges: [] }, null, '\t'),
  ],
  [
    'indented otherwise',
    MINE,
    JSON.stringify({ nodes: [card('a', 'Alpha'), card('b', 'Beta theirs', 300)], edges: [] }, null, 2),
  ],
]
const openings: [string, (path: string) => Promise<unknown>][] = [
  ['opened as a canvas', (path) => workspace.openCanvas(path)],
  ['opened as a note', (path) => workspace.open(path)],
]
describe.each(openings)('a canvas %s, with an unsaved change, changed on disk meanwhile', (_, open) => {
  test.each(cases)('(%s) parses, the last write stands, and a version holds the other', async (_, mine, theirs) => {
    const { held, file } = await meanwhile(open, mine, theirs)
    expect(parses(held)).toBe(true)
    expect(parses(file)).toBe(true)
    expect(held).toBe(mine)
    expect(file).toBe(mine)
    expect(versions).toContain(theirs)
  })
})
