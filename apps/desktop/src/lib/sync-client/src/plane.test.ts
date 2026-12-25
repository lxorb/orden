import { describe, expect, test } from 'vitest'
import { type Canvas, readCanvas, writeCanvas } from '@orden/markdown/canvas'
import { stamped } from '@orden/markdown/canvas-stamp'
import { pushPlane, readPlane } from '@orden/rooms/plane'
import { seedPlane } from '@orden/sync-core'
import * as Y from 'yjs'
import type { PlaneSurface } from '@orden/markdown/plane'
import { attachPlane } from './binding'
import { Engine } from './engine'
import { MemoryDisk } from './memory-disk'
import { documentRows, entryRow, seededStore, spaceRows } from '../test/sim-device'
import { testWorld } from '../test/test-world'

const ROOT = '/device/space'
const SPACE = 'space'
const ID = 'c1'
function card(id: string, text: string, x = 0): Canvas['nodes'][number] {
  return { id, type: 'text', text, x, y: 0, width: 200, height: 80 }
}
function plane(...nodes: Canvas['nodes']): Canvas {
  return readCanvas(writeCanvas({ nodes, edges: [], ink: [], at: {}, gone: {} }))
}
async function device(on: Canvas) {
  const text = writeCanvas(on)
  const board = entryRow({ id: ID, space_id: SPACE, kind: 'canvas', name: 'Board.canvas' })
  const store = await seededStore('d0', [
    ...spaceRows(SPACE, ROOT, 1),
    ...documentRows(board, seedPlane(ID, 1, on), text),
  ])
  const disk = new MemoryDisk()
  await disk.typed(`${ROOT}/Board.canvas`, text)
  return { store, note: { onDisk: text }, engine: await Engine.start(testWorld(disk), store.open()) }
}
function surface(canvas: Canvas): PlaneSurface & { canvas: Canvas; heard: Canvas[] } {
  const made = {
    canvas,
    shared: null,
    follow: () => undefined,
    heard: [] as Canvas[],
    arrived(next: Canvas) {
      made.canvas = next
      made.heard.push(next)
    },
    handsAre: () => undefined,
    historyIs: () => undefined,
  }
  return made
}
const ids = (canvas: Canvas) => canvas.nodes.map((one) => one.id).sort()
describe('a canvas under v2', () => {
  test('what the plane had that the document did not goes in as this device’s, and nothing else is written', async () => {
    const { engine, note } = await device(plane(card('a', 'One')))
    const board = surface(plane(card('a', 'One'), card('b', 'Two', 300)))
    const join = await attachPlane(engine, ID, note, board, () => true)
    const doc = engine.core.docs.get(ID)
    expect(join).not.toBeNull()
    expect(board.shared).not.toBeNull()
    expect(ids(readPlane(doc?.live ?? new Y.Doc()))).toEqual(['a', 'b'])
    doc?.flush()
    expect(doc?.hasPending).toBe(true)
    join?.part()
  })
  test('a plane that says what the document says joins without an edit', async () => {
    const { engine, note } = await device(plane(card('a', 'One')))
    const board = surface(plane(card('a', 'One')))
    await attachPlane(engine, ID, note, board, () => true)
    const doc = engine.core.docs.get(ID)
    expect(doc?.flush()).toBe(false)
  })
  test('drawing goes into the document, and writes nothing until the pause', async () => {
    const { engine, note, store } = await device(plane(card('a', 'One')))
    const board = surface(plane(card('a', 'One')))
    await attachPlane(engine, ID, note, board, () => true)
    const writes = store.writes
    const before = board.canvas
    const after = plane(card('a', 'One'), card('c', 'Drawn here', 600))
    board.shared?.push(before, after)
    const doc = engine.core.docs.get(ID)
    expect(ids(readPlane(doc?.live ?? new Y.Doc()))).toEqual(['a', 'c'])
    expect(store.writes).toBe(writes)
    await engine.landing(ID, null, writeCanvas(after))
    expect(store.writes).toBe(writes + 1)
  })
  test('another device’s card reaches the plane on screen', async () => {
    const { engine, note } = await device(plane(card('a', 'One')))
    const board = surface(plane(card('a', 'One')))
    await attachPlane(engine, ID, note, board, () => true)
    const live = engine.core.docs.get(ID)?.live
    if (!live) throw new Error('no document')
    const there = new Y.Doc()
    Y.applyUpdate(there, Y.encodeStateAsUpdate(live))
    pushPlane(there, readPlane(there), plane(card('a', 'One'), card('d', 'From there', 900)))
    Y.applyUpdate(live, Y.encodeStateAsUpdate(there, Y.encodeStateVector(live)), 'pulled')
    expect(ids(board.canvas)).toEqual(['a', 'd'])
  })
  test('a plane whose attach failed hears nothing of the document until it is attached again', async () => {
    const { engine, note } = await device(plane(card('a', 'One')))
    const board = surface(plane(card('a', 'One')))
    const { arrived } = board
    board.arrived = () => {
      throw new Error('the plane could not draw it')
    }
    await expect(attachPlane(engine, ID, note, board, () => true)).rejects.toThrow('the plane could not draw it')
    board.arrived = arrived
    const live = engine.core.docs.get(ID)?.live
    if (!live) throw new Error('no document')
    pushPlane(live, readPlane(live), plane(card('a', 'One'), card('d', 'From there', 900)))
    expect(board.heard).toEqual([])
    await attachPlane(engine, ID, note, board, () => true)
    expect(ids(board.canvas)).toEqual(['a', 'd'])
  })
})
describe('one card written in on both sides', () => {
  const was = plane(card('a', 'One'))
  const said = (text: string, now: number) => stamped(was, plane(card('a', text)), now)
  const words = (canvas: Canvas) => canvas.nodes.map((one) => 'text' in one && one.text)
  async function heard(here: Canvas, there: Canvas, read = was) {
    const { engine } = await device(was)
    const note = { onDisk: writeCanvas(read) }
    const doc = await engine.hold(ID)
    if (!doc) throw new Error('no document')
    const theirs = new Y.Doc()
    Y.applyUpdateV2(theirs, doc.whole())
    pushPlane(theirs, readPlane(theirs), there)
    doc.took(Y.encodeStateAsUpdateV2(theirs), 2)
    const board = surface(here)
    const join = await attachPlane(engine, ID, note, board, () => true)
    return { board, doc, join, engine, note }
  }
  test('keeps the words of both, whichever came later, and joins again without repeating them', async () => {
    for (const [mine, yours] of [
      [1, 2],
      [2, 1],
    ] as const) {
      const { board, join, engine, note } = await heard(said('One here', mine), said('One there', yours))
      expect(words(board.canvas)).toEqual(['One here there'])
      join?.part()
      board.canvas = stamped(board.canvas, plane(card('a', 'One here there too')), 9)
      await attachPlane(engine, ID, note, board, () => true)
      expect(words(board.canvas)).toEqual(['One here there too'])
    }
  })
  test('from a file the document does not know, brings what was changed here since and nothing that was not', async () => {
    const read = said('Buy milk', 1)
    const { board } = await heard(said('mine', 2), said('other', 3), read)
    expect(words(board.canvas)).toEqual([expect.stringMatching(/mine[^]*other|other[^]*mine/)])
    const idle = await heard(read, said('Buy bread', 3), read)
    expect(words(idle.board.canvas)).toEqual(['Buy bread'])
    expect([idle.doc.flush(), idle.doc.hasPending]).toEqual([false, false])
  })
  test('takes a document begun anew as it is, and writes nothing of its own into it', async () => {
    const { board, doc } = await heard(said('One here', 2), was)
    doc.restart(seedPlane(ID, 2, said('One there', 1)), 1, 2, 7)
    expect(words(board.canvas)).toEqual(['One there'])
    expect(doc.hasPending).toBe(false)
  })
})
