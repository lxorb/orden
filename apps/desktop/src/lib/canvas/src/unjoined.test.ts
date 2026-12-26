import { expect, test, vi } from 'vitest'
import * as Y from 'yjs'
import { type Canvas, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { mergeCanvasFiles } from '@orden/markdown/canvas-merge'
import { stamped } from '@orden/markdown/canvas-stamp'
import { pushPlane, readPlane, seedPlane } from '@orden/rooms/plane'
import { mergedOn } from '@orden/sync-core'

vi.mock('../../plane/src/api', () => ({}))
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { CanvasStore } = await import('./store.svelte')
const card = { id: 'a', type: 'text', x: 0, y: 0, width: 200, height: 80, text: 'Alpha' } as const
const START = writeCanvas({ nodes: [card], edges: [], ink: [], at: { a: 5 }, gone: {} })
const wordsOf = (canvas: Canvas) => canvas.nodes.map((one) => ('text' in one ? one.text : '')).join(' ')
const adding = (word: string) => (canvas: Canvas) => ({
  ...canvas,
  nodes: canvas.nodes.map((one) => ('text' in one ? { ...one, text: `${one.text} ${word}` } : one)),
})
function docOf(client: number): Y.Doc {
  const doc = new Y.Doc()
  doc.clientID = client
  return doc
}
function world(clock: number, clients: readonly [number, number]) {
  const path = '/space/Board.canvas'
  const note = new NoteDoc({ kind: 'canvas', path, name: 'Board.canvas', text: START, dirty: false }, () => undefined)
  const store = new CanvasStore(new Tab(note, 'pane'))
  const [near, far] = [docOf(clients[0]), docOf(clients[1])]
  seedPlane(near, readCanvas(START))
  Y.applyUpdate(far, Y.encodeStateAsUpdate(near))
  let [disk, open] = [START, readCanvas(START)]
  let count = 0
  const [own, others] = [new Set<string>(), new Set<string>()]
  const save = () => {
    store.part()
    disk = note.text
    note.onDisk = disk
    note.letGo()
  }
  const arrives = (text: string) => {
    if (note.dirty) {
      const [mine, base] = [note.text, note.onDisk ?? '']
      note.tookWhole(mine === base ? text : (mergeCanvasFiles(base, mine, text, mergedOn) ?? mine))
      note.onDisk = text
    } else note.readFromDisk(text)
    store.plane.follow()
    save()
  }
  const said = (kind: Set<string>) => {
    const word = ['quick', 'jumps', 'glove', 'width'][count++] ?? ''
    kind.add(word)
    return word
  }
  const types = () => store.edit(adding(said(own)))
  const steps: Record<string, () => void> = {
    types,
    'types and saves': () => {
      types()
      save()
    },
    undoes: () => {
      own.clear()
      store.undo()
    },
    'the other device': () => {
      const there = readPlane(far)
      pushPlane(far, there, stamped(there, adding(said(others))(there), clock))
      pushPlane(near, readPlane(near), readCanvas(disk))
      Y.applyUpdate(near, Y.encodeStateAsUpdate(far))
      Y.applyUpdate(far, Y.encodeStateAsUpdate(near))
      arrives(writeCanvas(readPlane(near)))
    },
    'a program that keeps the times': () => {
      open = adding(said(others))(readCanvas(disk))
      arrives(writeCanvas(open))
    },
    'a program that drops the times': () => {
      const { nodes } = adding(said(others))(readCanvas(disk))
      arrives(JSON.stringify({ nodes, edges: [] }))
    },
    'a program that did not read again': () => {
      const timed = Object.keys(open.at).length > 0
      open = adding(said(others))(timed ? open : readCanvas(disk))
      const overwrites = !store.plane.canUndo
      for (const kind of overwrites ? [own, others] : [])
        for (const one of kind) if (!wordsOf(open).includes(one)) kind.delete(one)
      arrives(writeCanvas(open))
    },
  }
  const lost = () => [...own, ...others].filter((one) => !wordsOf(store.canvas).includes(one))
  return { steps, lost, store, note, save, arrives }
}
const NAMES = Object.keys(world(1000, [1, 2]).steps)
const ways = (length: number): string[][] =>
  length ? ways(length - 1).flatMap((way) => NAMES.map((name) => [...way, name])) : [[]]
test.each([
  ['a slow clock', 1000, [1, 2]],
  ['a slow clock, its time kept', 1000, [2, 1]],
  ['a fast clock', 9e12, [1, 2]],
  ['a fast clock, its time dropped', 9e12, [2, 1]],
] as const)('before the room is joined, no order of four changes loses a word, with %s', (_, clock, clients) => {
  const bad: string[] = []
  for (const way of ways(4)) {
    const { steps, lost, store, note } = world(clock, clients)
    for (const name of way) {
      steps[name]?.()
      const words = lost()
      if (!words.length) continue
      bad.push(`${way.join(' > ')} | ${name}: ${words.join()} not in ${wordsOf(store.canvas)}`)
      break
    }
    store.part()
    if (wordsOf(readCanvas(note.text)) !== wordsOf(store.canvas)) bad.push(`${way.join(' > ')} is not what is written`)
    store.gone()
  }
  expect([bad.length, bad.slice(0, 12)]).toEqual([0, []])
})
test.each([
  ['its times', 100, true],
  ['no times', 40, false],
] as const)(
  'a program that writes the first text with a word more and %s takes back none of %i saves',
  (_, saves, timed) => {
    const { store, save, arrives } = world(1000, [1, 2])
    const drawn = Array.from({ length: saves }, (_, at) => ({ ...card, id: `c${at}`, text: `drawn${at}`, x: at * 300 }))
    for (const one of drawn) {
      store.edit((canvas) => ({ ...canvas, nodes: [...canvas.nodes, one] }))
      save()
    }
    const late = adding('late')(readCanvas(START))
    arrives(writeCanvas(timed ? late : { ...late, at: {} }))
    expect(wordsOf(store.canvas).split(' ').sort()).toEqual(['Alpha', 'late', ...drawn.map((one) => one.text)].sort())
    const nodes = store.canvas.nodes.filter((one) => one.id !== 'c0')
    arrives(writeCanvas({ ...store.canvas, nodes, at: {}, gone: {} }))
    expect(store.canvas.nodes.map((one) => one.id)).toEqual(nodes.map((one) => one.id))
    store.gone()
  },
)
