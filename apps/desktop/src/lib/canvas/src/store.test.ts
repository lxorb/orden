import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { linearly } from '../../../../../../scripts/growth'

const exporting = vi.hoisted(() => ({ fails: false }))
vi.mock('../../plane/src/api', () => ({
  exportCanvasPng: () => (exporting.fails ? Promise.reject(new Error('the disk is full')) : Promise.resolve(null)),
}))
type CropPicture = typeof import('../../picture-crop/src/api').cropPicture
const cropping = vi.hoisted(() => ({ asked: [] as unknown as Parameters<CropPicture> }))
vi.mock('../../picture-crop/src/api', () => ({
  cropPicture: (...asked: Parameters<CropPicture>) => {
    cropping.asked = asked
    return Promise.resolve()
  },
}))
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { CanvasStore } = await import('./store.svelte')
const { blankCanvas, readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
const { stamped } = await import('@orden/markdown/canvas-stamp')
const { canvasMenu, run } = await import('./actions')
const { sized, strokeBox } = await import('../../plane/src/api')
const { locking, withWidth, wordsChanged } = await import('../../plane/src/api')
type Canvas = import('@orden/markdown/canvas').Canvas
type CanvasNode = import('@orden/markdown/canvas').CanvasNode
type InkStroke = import('@orden/markdown/canvas').InkStroke
type Shared = import('@orden/markdown/plane').SharedPlane
type Pushed = import('@orden/markdown/plane').Pushed
type Store = InstanceType<typeof CanvasStore>
type Note = InstanceType<typeof NoteDoc>
const card = (id: string, x = 0): CanvasNode => ({
  id,
  type: 'text',
  x,
  y: 0,
  width: 250,
  height: 60,
  text: id,
})
const at = (x: number, y = 0, t = 0) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t })
const stroke = (id: string, points = [at(0)]): InkStroke => ({ id, tool: 'pen', color: '#000000', size: 2, points })
const blank = (): Canvas => ({ nodes: [], edges: [], ink: [], at: {}, gone: {} })
const holding = (...nodes: CanvasNode[]) => writeCanvas({ ...readCanvas(blankCanvas()), nodes })
function opened(text = blankCanvas()) {
  const note = new NoteDoc(
    { kind: 'canvas', path: '/space/Board.canvas', name: 'Board.canvas', text, dirty: false },
    () => undefined,
  )
  const tab = new Tab(note, 'pane')
  return { store: new CanvasStore(tab), note, tab }
}
function room(): Shared & { pushed: Canvas[]; hows: Pushed[]; undone: number } {
  return {
    pushed: [],
    hows: [],
    undone: 0,
    push(_before: Canvas, after: Canvas, how: Pushed = 'step') {
      this.pushed.push(after)
      this.hows.push(how)
    },
    undo() {
      this.undone++
      return true
    },
    redo() {
      return false
    },
    hand() {
      return undefined
    },
  }
}
const ids = (canvas: Canvas) => canvas.nodes.map((node) => node.id)
const draw = (store: Store, canvas: Partial<Canvas>, run?: string) => store.edit((was) => ({ ...was, ...canvas }), run)
const lay = (store: Store, names: string, run?: string) =>
  draw(store, { nodes: Array.from(names, (id, index) => card(id, index * 300)) }, run)
const laid = (store: Store) => ids(store.canvas).join('')

describe('a plane in a space somebody shared to read takes', () => {
  test('no edit at all', () => {
    const { store, note } = opened()
    store.plane.readOnly = true
    lay(store, 'a')
    expect(laid(store)).toBe('')
    expect(readCanvas(note.text).nodes).toEqual([])
    expect(note.dirty).toBe(false)
  })
  test('no undo or redo of what was done before it became read only', () => {
    const { store, note } = opened()
    lay(store, 'a')
    store.undo()
    lay(store, 'b')
    store.plane.readOnly = true
    const before = note.text
    store.undo()
    expect(laid(store)).toBe('b')
    store.redo()
    expect(laid(store)).toBe('b')
    expect(note.text).toBe(before)
  })
})
describe('a gesture that edits as it goes', () => {
  test('is one step to take back, however many points the drag had, and the next drag is another', () => {
    const { store } = opened()
    lay(store, 'abcd')
    lay(store, 'abc', 'rub:1')
    lay(store, 'ab', 'rub:1')
    lay(store, 'a', 'rub:2')
    store.undo()
    expect(laid(store)).toBe('ab')
    store.undo()
    expect(laid(store)).toBe('abcd')
    expect(store.plane.canUndo).toBe(true)
  })
  test('that a pinch took over is taken back whole, and leaves nothing to redo', () => {
    const { store } = opened()
    lay(store, 'abc')
    lay(store, 'ab', 'rub:1')
    lay(store, 'a', 'rub:1')
    expect(store.plane.takeBack('rub:1')).toBe(true)
    expect(laid(store)).toBe('abc')
    expect([store.plane.canUndo, store.plane.canRedo]).toEqual([true, false])
  })
  test('and only that one, never one before it or what came after it', () => {
    const { store } = opened()
    lay(store, 'ab', 'rub:1')
    expect(store.plane.takeBack('rub:2')).toBe(false)
    lay(store, 'abc')
    expect(store.plane.takeBack('rub:1')).toBe(false)
    expect(laid(store)).toBe('abc')
  })
  test('ends with an undo, so what the same drag does next is a step of its own', () => {
    const { store } = opened()
    lay(store, 'a', 'width')
    store.undo()
    lay(store, 'b', 'width')
    expect(store.plane.canRedo).toBe(false)
    store.undo()
    expect(laid(store)).toBe('')
    store.redo()
    expect(laid(store)).toBe('b')
  })
  test('of the width widens every picked stroke, and one undo takes it back (#432)', () => {
    const { store } = opened()
    draw(store, { ink: [stroke('a'), stroke('b'), stroke('c')] })
    for (const size of [4, 6]) draw(store, sized(store.canvas, ['a', 'b'], size), 'width:1')
    expect(store.canvas.ink.map((one) => one.size)).toEqual([6, 6, 2])
    store.undo()
    expect(store.canvas.ink.map((one) => one.size)).toEqual([2, 2, 2])
  })
})
describe('the file is written', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  test('once the drawing rests', () => {
    const { store, note } = opened()
    const written = vi.spyOn(note, 'replace')
    for (const names of ['a', 'ab', 'abc']) {
      lay(store, names)
      vi.advanceTimersByTime(100)
    }
    expect(written).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1300)
    expect(written).toHaveBeenCalledTimes(1)
    expect(ids(readCanvas(note.text))).toEqual(['a', 'b', 'c'])
  })
  test('within ten seconds of drawing without a rest, and never while the pen is down', () => {
    const { store, note } = opened()
    const written = vi.spyOn(note, 'replace')
    for (let line = 0; line < 12; line++) {
      store.plane.holding = true
      const before = written.mock.calls.length
      vi.advanceTimersByTime(900)
      expect(written).toHaveBeenCalledTimes(before)
      store.plane.holding = false
      draw(store, { nodes: [...store.canvas.nodes, card(`s${line}`)] })
      vi.advanceTimersByTime(100)
    }
    expect(written).toHaveBeenCalledTimes(1)
  })
  test('once when undo and redo are held down, not on every step', () => {
    const { store, note } = opened()
    for (const names of ['a', 'ab', 'abc', 'abcd']) lay(store, names)
    vi.advanceTimersByTime(1300)
    const written = vi.spyOn(note, 'replace')
    for (const left of ['abc', 'ab', 'a']) {
      store.undo()
      expect(laid(store)).toBe(left)
    }
    store.redo()
    expect(laid(store)).toBe('ab')
    expect(written).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1300)
    expect(written).toHaveBeenCalledTimes(1)
    expect(ids(readCanvas(note.text))).toEqual(['a', 'b'])
  })
  test('a moment after a room spoke, and not when it said what the file already says', () => {
    const { store, note } = opened()
    store.plane.shared = room()
    store.plane.arrived(store.canvas)
    vi.advanceTimersByTime(1300)
    expect(note.dirty).toBe(false)
    const before = note.text
    store.plane.arrived({ ...store.canvas, nodes: [card('theirs', 400)], at: { theirs: 1000 } })
    expect(laid(store)).toBe('theirs')
    expect(note.text).toBe(before)
    vi.advanceTimersByTime(1300)
    expect(ids(readCanvas(note.text))).toEqual(['theirs'])
  })
  test('with the icon and its colour, of which a room says nothing, and its own write is no news to write again', () => {
    const { store, note } = opened(JSON.stringify({ nodes: [], edges: [], orden: { icon: 'star', iconColor: 'red' } }))
    store.plane.arrived({ ...blank(), nodes: [card('a')] })
    expect(store.canvas).toMatchObject({ icon: 'star', iconColor: 'red' })
    vi.runOnlyPendingTimers()
    const { revision, text } = note
    expect(JSON.parse(text).orden.iconColor).toBe('red')
    expect(store.plane.follow()).toBe(false)
    vi.runOnlyPendingTimers()
    expect(vi.getTimerCount()).toBe(0)
    expect([note.revision, note.text]).toEqual([revision, text])
  })
})
describe('a plane that is in a room (#2173)', () => {
  test('sends what it changed to the room rather than remembering it here, and still writes the file', () => {
    const { store, note } = opened()
    const shared = room()
    store.plane.shared = shared
    lay(store, 'a', 'rub:1')
    expect(shared.pushed.map(ids)).toEqual([['a']])
    expect(store.plane.canUndo).toBe(false)
    store.plane.historyIs({ undo: true, redo: false })
    expect(store.plane.canUndo).toBe(true)
    store.undo()
    expect(shared.undone).toBe(1)
    lay(store, 'ab', 'rub:2')
    expect(store.plane.takeBack('rub:2')).toBe(true)
    expect(shared.undone).toBe(2)
    store.part()
    expect(ids(readCanvas(note.text))).toEqual(['a', 'b'])
  })
  test('has nothing from before the room to take back once the room is gone', () => {
    const { store } = opened()
    lay(store, 'a')
    store.plane.shared = room()
    lay(store, 'ab')
    store.plane.shared = null
    expect(store.plane.canUndo).toBe(false)
    store.undo()
    expect(laid(store)).toBe('ab')
  })
  test('has nothing to take back in a room just joined', () => {
    const { store } = opened()
    store.plane.shared = room()
    store.plane.historyIs({ undo: true, redo: true })
    store.plane.shared = room()
    expect([store.plane.canUndo, store.plane.canRedo]).toEqual([false, false])
  })
  test('hands the room the steps of one drag as one step', () => {
    const { store } = opened(holding(card('a')))
    const shared = room()
    store.plane.shared = shared
    for (const x of [10, 20, 30]) draw(store, { nodes: [card('a', x)] }, 'drag')
    draw(store, { nodes: [card('a', 40)] })
    expect(shared.hows).toEqual(['step', 'more', 'more', 'step'])
  })
})
describe('a plane written after it opens', () => {
  function drawnPlane(count: number): string {
    const line = (index: number) => Array.from({ length: 10 }, (_, step) => at(index * 10 + step, step, step * 12))
    const ink = Array.from({ length: count }, (_, index) => stroke(`s${String(index).padStart(4, '0')}`, line(index)))
    return writeCanvas({ ...blank(), ink, at: Object.fromEntries(ink.map((one) => [one.id, 1])) })
  }
  async function watched(text: string) {
    const { store, note } = opened(text)
    for (let turn = 0; turn < 20; turn++) await new Promise((go) => setTimeout(go, 0))
    const handed: { inserted: number; known: boolean }[] = []
    const replace = note.live.replace.bind(note.live)
    note.live.replace = (text, recorded, changes) => {
      const inserted = changes ? changes.reduce((sum, one) => sum + one.insert.length, 0) : text.length
      handed.push({ inserted, known: changes !== undefined })
      return replace(text, recorded, changes)
    }
    const drawn = (ink: InkStroke[]) => {
      draw(store, { ink })
      store.part()
      expect(note.text).toBe(writeCanvas(store.canvas))
      expect(note.live.text.toString()).toBe(note.text)
    }
    return { store, note, handed, drawn }
  }
  const more = (ink: InkStroke[], id = 'new') => [...ink, { ...ink[0]!, id }]
  test.each([
    ['the stroke drawn', (ink: InkStroke[]) => more(ink)],
    ['the stroke rubbed out of the middle', (ink: InkStroke[]) => ink.filter((_, index) => index !== 150)],
  ])('hands the document %s, not the plane', async (_what, change) => {
    const { store, note, handed, drawn } = await watched(drawnPlane(300))
    drawn(change(store.canvas.ink))
    expect(handed).toMatchObject([{ known: true }])
    expect(handed[0]?.inserted).toBeLessThan(note.text.length / 50)
  })
  test('by some other program is compared once, and then the same way', async () => {
    const { store, handed, drawn } = await watched(JSON.stringify(JSON.parse(drawnPlane(50))))
    for (const id of ['one', 'two']) drawn(more(store.canvas.ink, id))
    expect(handed.map((one) => one.known)).toEqual([false, true])
  })
})
test('a card taken back by undo stays away when another program writes before the undo is written', () => {
  const { store, note } = opened()
  lay(store, 'a')
  store.part()
  note.letGo()
  store.undo()
  const theirs = readCanvas(note.text)
  note.replace(writeCanvas({ ...theirs, nodes: [...theirs.nodes, card('theirs')] }))
  note.letGo()
  store.plane.follow()
  expect(laid(store)).toBe('theirs')
})
test('what a program that writes no times changed and deleted stands, beside what was drawn here since (#2538)', () => {
  const { store, note } = opened()
  lay(store, 'abcdef')
  store.part()
  const early = note.text
  lay(store, 'abcdefg')
  store.part()
  const file = JSON.parse(note.text) as { nodes: { id: string; text: string }[] }
  const nodes = file.nodes.filter((node) => node.id !== 'e')
  const changed: Record<string, string> = { a: 'a changed', b: 'Before b', c: 'changed', d: 'Down' }
  for (const node of nodes) node.text = changed[node.id] ?? node.text
  const words = () => Object.fromEntries(store.canvas.nodes.map((node) => [node.id, 'text' in node && node.text]))
  const typed = (id: string) =>
    store.canvas.nodes.map((node) => (node.id === id ? { ...card(id, node.x), text: 'typed here' } : node))
  draw(store, { nodes: typed('f') })
  note.replace(JSON.stringify({ ...file, nodes }))
  store.plane.follow()
  expect(words()).toEqual({ ...changed, f: 'typed here', g: 'g' })
  for (const unsaid of [early, '', note.text.slice(0, 200), '{"nodes":[]}']) {
    note.replace(unsaid)
    store.plane.follow()
    expect(words()).toEqual({ ...changed, f: 'typed here', g: 'g' })
  }
})
test('words typed in a card, a shape and a frame stay beside what a program without times wrote in the same ones', () => {
  const plan = { ...card('t'), text: 'The plan' } as CanvasNode
  const shape = { ...plan, id: 's', type: 'shape', shape: 'ellipse' } as CanvasNode
  const frame = { id: 'g', type: 'group', x: 0, y: 200, width: 400, height: 300, label: 'The plan' } as CanvasNode
  const { store, note } = opened(holding(plan, shape, frame))
  const theirs = note.text.replaceAll('The plan', 'Their The plan')
  const said = () => store.canvas.nodes.map((node) => ('text' in node ? node.text : 'label' in node && node.label))
  const mine = readCanvas(note.text.replaceAll('The plan', 'The plan mine'))
  draw(store, { nodes: mine.nodes })
  note.replace(theirs)
  store.plane.follow()
  expect(said()).toEqual(Array(3).fill('Their The plan mine'))
  expect(readCanvas(note.text).nodes).toEqual(store.canvas.nodes)
})
test('an older file put back while the canvas is in no pane is what it shows when it opens again', () => {
  const { store, note, tab } = opened()
  lay(store, 'a')
  store.part()
  const older = note.text
  lay(store, 'ab')
  store.gone()
  note.readFromDisk(older)
  const again = new CanvasStore(tab)
  expect([laid(again), note.text, note.dirty]).toEqual(['a', older, false])
  again.gone()
})
test('a canvas another program cleared of every card is cleared, but for what was drawn here since', () => {
  const { store, note } = opened()
  lay(store, 'ab')
  store.part()
  const cleared = JSON.stringify({ ...(JSON.parse(note.text) as object), nodes: [] })
  lay(store, 'abc')
  note.replace(cleared)
  store.plane.follow()
  expect(laid(store)).toBe('c')
})
describe('a version put back from the history (#533)', () => {
  function put(version = holding(card('kept')), restored = true) {
    const { store, note } = opened(version)
    draw(store, { nodes: [card('later', 300)] })
    store.part()
    const shared = room()
    return {
      store,
      shared,
      back: () => {
        note.replace(version)
        if (restored) note.restoredAt = note.revision
        store.plane.follow()
      },
    }
  }
  test('is the plane, whole, with what was deleted since and without what was drawn, and one step undo takes back', () => {
    const { store, back } = put()
    back()
    expect(laid(store)).toBe('kept')
    expect(Object.keys(store.canvas.gone)).toEqual(['later'])
    store.undo()
    expect(laid(store)).toBe('later')
  })
  test('goes to the room as what it changed', () => {
    const { store, shared, back } = put()
    store.plane.shared = shared
    back()
    expect(shared.pushed.map(ids)).toEqual([['kept']])
  })
  test('is merged, as before, where the same words arrive from a sync instead', () => {
    const { store, back } = put(undefined, false)
    back()
    expect(laid(store)).toBe('later')
  })
})
describe('a rename the plane follows (#2173)', () => {
  const linked = (file: string): CanvasNode => ({ id: 'f', type: 'file', file, x: 0, y: 0, width: 400, height: 400 })
  const renamed = (canvas: Canvas): Canvas => ({
    ...canvas,
    nodes: canvas.nodes.map((node) => (node.id === 'f' ? linked('New.md') : node)),
  })
  const files = (store: Store) => store.canvas.nodes.map((node) => (node.type === 'file' ? node.file : node.id))
  test('is no step undo takes back, and the steps undo goes to point at the new name too', () => {
    const { store } = opened()
    draw(store, { nodes: [linked('Old.md')] })
    draw(store, { nodes: [linked('Old.md'), card('a')] })
    store.plane.relinked(renamed)
    store.undo()
    expect(files(store)).toEqual(['New.md'])
    store.undo()
    expect(files(store)).toEqual([])
    store.redo()
    expect(files(store)).toEqual(['New.md'])
  })
  test('goes to a room aside, where undo does not reach it', () => {
    const { store } = opened(holding(linked('Old.md')))
    const shared = room()
    store.plane.shared = shared
    store.plane.relinked(renamed)
    expect(shared.hows).toEqual(['aside'])
  })
})
describe('an edit another window made meanwhile (#1847)', () => {
  function edited(change: (nodes: CanvasNode[]) => CanvasNode[]) {
    const { store, note } = opened(holding(card('a'), card('b', 300)))
    draw(store, { nodes: [{ ...card('a'), y: 200 }, card('b', 300)] })
    store.part()
    const theirs = readCanvas(note.text)
    note.replace(writeCanvas(stamped(theirs, { ...theirs, nodes: change(theirs.nodes) }, Date.now() + 60_000)))
    store.plane.follow()
    return store
  }
  const where = (store: Store) => Object.fromEntries(store.canvas.nodes.map((node) => [node.id, node.y]))
  test('stays when undo takes this window’s own edit back, and comes again with a redo', () => {
    const store = edited((nodes) => nodes.map((node) => (node.id === 'b' ? { ...node, y: 500 } : node)))
    expect(store.plane.canUndo).toBe(true)
    store.undo()
    expect(where(store)).toEqual({ a: 0, b: 500 })
    store.redo()
    expect(where(store)).toEqual({ a: 200, b: 500 })
  })
  test('is in every step undo goes back to, what it deleted and what it drew', () => {
    const fewer = edited((nodes) => nodes.filter((node) => node.id !== 'b'))
    fewer.undo()
    expect(where(fewer)).toEqual({ a: 0 })
    const more = edited((nodes) => [...nodes, card('c', 600)])
    more.undo()
    expect(where(more)).toEqual({ a: 0, b: 0, c: 0 })
    expect(laid(more)).toBe('abc')
  })
  test('keeps what it laid over or under what, through undo and redo', () => {
    const behind = card('c', 600)
    const edits: [string, (nodes: CanvasNode[]) => CanvasNode[]][] = [
      ['ba', ([a, b]) => [b!, a!]],
      ['cab', (nodes) => [behind, ...nodes]],
      ['acb', ([a, b]) => [a!, behind, b!]],
    ]
    for (const [order, change] of edits) {
      const store = edited(change)
      expect(laid(store)).toBe(order)
      store.undo()
      expect(laid(store)).toBe(order)
      store.redo()
      expect(laid(store)).toBe(order)
    }
  })
})
describe('pasted onto a plane', () => {
  test('ink on its own lands centred on the pointer, as cards do', () => {
    const { store } = opened()
    const ink = [stroke('s', [at(0), at(100), at(100, 100)])]
    run.paste(store, { ...blank(), ink }, '', { x: 1000, y: 2000 })
    const box = strokeBox(store.canvas.ink[0]!)
    expect(Math.round(box.x + box.width / 2)).toBe(1000)
    expect(Math.round(box.y + box.height / 2)).toBe(2000)
  })
  test.each([
    ['https://example.com/a?b=c', 'link'],
    ['https://example.com is where it is', 'text'],
    ['https://example.com\nhttps://example.org', 'text'],
    ['https://example.com\n\nsee above', 'text'],
  ])('%j is a %s', (text, type) => {
    const { store } = opened()
    run.paste(store, blank(), text, { x: 0, y: 0 })
    expect(store.canvas.nodes).toMatchObject([type === 'link' ? { type, url: text } : { type, text, bare: true }])
  })
})
describe('a plane whose tab is switched away from and back', () => {
  test('can still take back what was drawn on it', () => {
    const { store, note, tab } = opened()
    lay(store, 'a')
    store.part()
    const again = new CanvasStore(tab)
    again.undo()
    expect(laid(again)).toBe('')
    again.part()
    expect(readCanvas(note.text).nodes).toEqual([])
  })
  test('but not past words that arrived while it was away', () => {
    const { store, note, tab } = opened()
    lay(store, 'a')
    store.part()
    note.replace(writeCanvas({ ...readCanvas(note.text), nodes: [card('b')] }))
    const again = new CanvasStore(tab)
    again.undo()
    expect(laid(again)).toBe('b')
  })
})
const view = (locked: string | null = null) => ({
  ...{ width: 800, height: 600, path: null, name: 'Board', palette: {} as never },
  ...{ onfind: () => undefined, onnarrow: () => undefined, again: () => undefined, drawn: () => null },
  ...{ narrowed: false, trusted: false, bare: locked !== null, locked },
})
describe('something locked in place', () => {
  function locked(names = 'a') {
    const { store } = opened()
    lay(store, names)
    draw(store, locking(store.canvas, ['a'], true))
    return store
  }
  const rows = (store: Store, id: string | null) => canvasMenu(store, { x: 10, y: 10 }, view(id))
  const press = (store: Store, id: string | null, label: string) =>
    rows(store, id)
      .find((row) => row?.label === label)
      ?.run()
  test('is never picked, alone or among others', () => {
    const store = locked('ab')
    store.pick('a')
    expect(store.picked).toEqual([])
    store.pickAll(['a', 'b'])
    expect(store.picked).toEqual(['b'])
  })
  test('is let go when an unlock is taken back', () => {
    const store = locked()
    draw(store, locking(store.canvas, ['a'], false))
    store.pick('a')
    store.undo()
    expect(store.picked).toEqual([])
  })
  test('is locked from the menu of what is picked, and let go of', () => {
    const { store } = opened()
    lay(store, 'a')
    store.pick('a')
    press(store, null, 'Lock')
    expect(store.canvas.nodes[0]?.locked).toBe(true)
    expect(store.picked).toEqual([])
  })
  test('is offered Unlock by its own menu, and nothing it cannot do, and is one step back', () => {
    const store = locked()
    const labels = rows(store, 'a').map((row) => row?.label)
    expect(['Unlock', 'Lock', 'Delete'].map((label) => labels.includes(label))).toEqual([true, false, false])
    press(store, 'a', 'Unlock')
    expect(store.canvas.nodes[0]?.locked).toBeUndefined()
    store.undo()
    expect(store.canvas.nodes[0]?.locked).toBe(true)
  })
  test('an export from its menu that fails says so, as every export does', async () => {
    const { busy } = await import('../../ui-kit/src/api')
    exporting.fails = true
    try {
      press(opened().store, null, 'Export as PNG')
      await vi.waitFor(() => expect(busy.trouble).toBe('Exporting: the disk is full'))
    } finally {
      exporting.fails = false
      busy.troubles.only()
    }
  })
})
test('a picture alone is cropped from the menu, keeps its width, and is one step back', async () => {
  const { store, tab } = opened()
  const { workspace } = await import('../../workspace/src/api')
  workspace.tabs = [tab]
  const photo: CanvasNode = { ...card('p'), type: 'file', file: 'assets/cat.png', width: 300, height: 200 }
  draw(store, { nodes: [photo, card('a', 400)] })
  const drawn = () => ({ src: 'blob:cat', naturalWidth: 900 }) as HTMLImageElement
  const offered = (path: string | null = '/space/Board.canvas') =>
    canvasMenu(store, { x: 10, y: 10 }, { ...view(), path, drawn }).some((row) => row?.label === 'Crop')
  store.pick('p')
  expect([offered(), offered(null)]).toEqual([true, false])
  store.pickAll(['p', 'a'])
  expect(offered()).toBe(false)
  store.pick('a')
  expect(offered()).toBe(false)
  const { id, file } = photo
  await run.crop(store, { id, file }, drawn(), '/space/Board.canvas')
  const [, , place] = cropping.asked
  expect(place('assets/cut.png', { width: 100, height: 200 })).toBe(true)
  expect(store.canvas.nodes[0]).toMatchObject({ file: 'assets/cut.png', x: 0, y: 0, width: 300, height: 600 })
  expect(place('assets/again.png', { width: 100, height: 200 })).toBe(false)
  store.undo()
  expect(store.canvas.nodes[0]).toMatchObject({ file: 'assets/cat.png', width: 300, height: 200 })
})
describe('a plane with something on it this app does not read', () => {
  interface File {
    nodes: { id: string; x: number; styleAttributes?: unknown }[]
    edges: { id: string }[]
    metadata?: unknown
  }
  const file = (note: Note) => JSON.parse(note.text) as File
  const metadata = { version: '1.0-1.0' }
  function vault() {
    const drawing = { id: 'x', type: 'excalidraw', x: 0, y: 0, width: 200, height: 100, file: 'D.excalidraw' }
    const nodes = [drawing, { ...card('a', 300), styleAttributes: { shape: 'pill' } }]
    const edges = [{ id: 'e', fromNode: 'x', toNode: 'a' }]
    const { store, note } = opened(`${JSON.stringify({ nodes, edges, metadata }, null, '\t')}\n`)
    const add = (id: string, x: number) => draw(store, { nodes: [...store.canvas.nodes, card(id, x)] })
    return { store, note, add }
  }
  test('keeps it all through an edit, written back with the edit in it', () => {
    const { store, note, add } = vault()
    add('b', 600)
    store.part()
    const written = file(note)
    expect(written.nodes.map((one) => one.id).sort()).toEqual(['a', 'b', 'x'])
    expect(written.nodes.find((one) => one.id === 'a')?.styleAttributes).toEqual({ shape: 'pill' })
    expect(written.edges.map((one) => one.id)).toEqual(['e'])
    expect(written.metadata).toEqual(metadata)
  })
  test('takes what another app changed in the file, even with the reader’s edits open', () => {
    const { store, note, add } = vault()
    add('b', 600)
    store.part()
    const written = file(note)
    add('c', 900)
    for (const x of [25, 50]) {
      const nodes = written.nodes.map((one) => (one.id === 'x' ? { ...one, x } : one))
      note.replace(`${JSON.stringify({ ...written, nodes }, null, '\t')}\n`)
      store.plane.follow()
    }
    expect(store.canvas.extras?.nodes.get('x')?.x).toBe(50)
    expect(ids(store.canvas).sort()).toEqual(['a', 'b', 'c'])
  })
  test('and lets a card taken away take its own fields and its edges with it', () => {
    const { store, note } = vault()
    lay(store, '')
    store.part()
    const written = file(note)
    expect(written.nodes.map((one) => one.id)).toEqual(['x'])
    expect(written.edges).toEqual([])
    expect(written.metadata).toEqual(metadata)
  })
})
describe('what is picked', () => {
  test('asked by id, answers what the list says, through every way of picking', () => {
    const { store } = opened(holding(card('a'), card('b', 300), card('c', 600)))
    const answers = () => ['a', 'b', 'c'].filter((id) => store.isPicked(id))
    store.pickAll(['a', 'c'])
    expect(answers()).toEqual(['a', 'c'])
    store.pick('b', true)
    expect(answers()).toEqual(['a', 'b', 'c'])
    store.pick('a', true)
    expect(answers()).toEqual(['b', 'c'])
    store.pick('c')
    expect(answers()).toEqual(['c'])
    store.picked = []
    expect(answers()).toEqual([])
    expect([...store.pickedSet]).toEqual([])
  })
  test('is only the card opened for writing, out of several', () => {
    const { store } = opened()
    lay(store, 'ab')
    store.pickAll(['a', 'b'])
    expect(run.write(store, 'b')).toBe(true)
    expect(store.picked).toEqual(['b'])
    expect(store.editing).toBe('b')
  })
  test('is picked no more once deleted, however the delete came, so an undo brings it back unpicked', () => {
    const { store } = opened()
    lay(store, 'ab')
    draw(store, { ink: [stroke('s')] })
    store.pickAll(['a', 'b', 's'])
    draw(store, { nodes: [card('b', 300)], ink: [] })
    expect(store.picked).toEqual(['b'])
    store.undo()
    expect(store.canvas.ink.map((one) => one.id)).toEqual(['s'])
    expect(store.picked).toEqual(['b'])
  })
  test('is framed, and an arrow alone frames the two cards it joins, not the whole plane', () => {
    const { store } = opened()
    const nodes = [card('a'), card('b', 600), { ...card('far', 20000), y: 20000 }]
    draw(store, { nodes, edges: [{ id: 'e', fromNode: 'a', toNode: 'b', label: 'pays' }] })
    store.pick('e')
    store.frame(800, 600)
    expect(store.camera.x).toBeCloseTo(425)
    expect(store.camera.y).toBeCloseTo(30)
  })
  test('opens its menu in time that grows with the pick, not its square', () => {
    const stores = new Map<number, Store>()
    function pickedAll(count: number) {
      const held = stores.get(count)
      if (held) return held
      const { store } = opened()
      const nodes = Array.from({ length: count }, (_, index) => card(`c${index}`, index * 300))
      const ink = nodes.map((_, index) => stroke(`s${index}`, [at(index, 500), at(index + 5, 500)]))
      draw(store, { nodes, ink })
      store.pickAll([...nodes, ...ink].map((one) => one.id))
      stores.set(count, store)
      return store
    }
    const rows = linearly((count) => canvasMenu(pickedAll(count), { x: 10, y: 10 }, view()), 4000)
    const labels = rows.map((row) => row?.label)
    expect(labels).toContain('Lock')
    expect(labels).not.toContain('Ungroup')
    expect(labels).not.toContain('Arrow at the end')
  })
})
describe('a text written on a plane', () => {
  const text = (id: string, words = '') =>
    ({ id, type: 'text', x: 0, y: 0, width: 250, height: 60, text: words, bare: true }) as const
  test.each([
    ['is one step to undo from the first press to the last key', ['one', 'one two'], ['one two'], []],
    ['leaves nothing behind when it was never written, not even a step', [], [], null],
    ['leaves nothing behind when its words were taken out again', ['one', ''], [], null],
  ] as const)('%s', (_what, keys, left, undone) => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [card('a')] }))
    const words = () => store.canvas.nodes.slice(1).map((node) => (node.type === 'text' ? node.text : ''))
    store.place(text('t'))
    for (const now of keys) store.write('t', now)
    store.editing = null
    expect(words()).toEqual(left)
    expect(store.plane.canUndo).toBe(undone !== null)
    store.undo()
    expect(words()).toEqual([])
    expect(store.canvas.nodes).toHaveLength(1)
  })
  test('is gone when a later visit empties it, and one undo brings its words back', () => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [text('t', 'kept')] }))
    store.editing = 't'
    store.write('t', '')
    store.editing = null
    expect(store.canvas.nodes).toEqual([])
    store.undo()
    expect(store.canvas.nodes).toMatchObject([{ id: 't', text: 'kept' }])
  })
  test('is as tall as its words after every change of them, their size or their width, and no other card is', () => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [card('a')] }))
    store.heightOf = (node) => node.text.length * (node.size ?? 1) + node.width
    const height = (id: string) => store.canvas.nodes.find((node) => node.id === id)?.height
    const was = height('a')
    store.place(text('t'))
    store.write('t', 'four')
    expect(height('t')).toBe(4 + text('t').width)
    store.edit((canvas) => wordsChanged(canvas, ['t', 'a'], { size: 36 }))
    expect(height('t')).toBe(4 * 36 + text('t').width)
    store.edit((canvas) => withWidth(canvas, 't', { x: 0, width: 50 }))
    expect(height('t')).toBe(4 * 36 + 50)
    store.write('a', 'other words')
    expect(height('a')).toBe(was)
  })
})
