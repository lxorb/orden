import { describe, expect, test, vi } from 'vitest'
import { linearly } from '../../../../../../scripts/growth'

vi.stubGlobal('localStorage', {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
  clear: () => undefined,
  key: () => null,
  length: 0,
})
const exporting = vi.hoisted(() => ({ fails: false }))
vi.mock('../../plane/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../plane/src/api')>()),
  exportCanvasPng: () => (exporting.fails ? Promise.reject(new Error('the disk is full')) : Promise.resolve(null)),
}))
type CropPicture = typeof import('../../picture-crop/src/api').cropPicture
const cropping = vi.hoisted(() => ({ asked: [] as unknown as Parameters<CropPicture> }))
vi.mock('../../picture-crop/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../picture-crop/src/api')>()),
  cropPicture: (...asked: Parameters<CropPicture>) => {
    cropping.asked = asked
    return Promise.resolve()
  },
}))
const { NoteDoc, Tab } = await import('../../documents/src/api')
const { CanvasStore } = await import('./store.svelte')
const { blankCanvas, readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
const { canvasMenu, run } = await import('./actions')
const { locking, withWidth, wordsChanged } = await import('../../plane/src/api')
const { pens } = await import('./pens.svelte')
type Canvas = import('@orden/markdown/canvas').Canvas
type CanvasNode = import('@orden/markdown/canvas').CanvasNode
type Shared = import('@orden/markdown/plane').SharedPlane
type Pushed = import('@orden/markdown/plane').Pushed
const card = (id: string, x = 0): CanvasNode => ({
  id,
  type: 'text',
  x,
  y: 0,
  width: 250,
  height: 60,
  text: id,
})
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
const draw = (store: InstanceType<typeof CanvasStore>, canvas: Canvas, run?: string) => store.edit(() => canvas, run)
test('a plane arriving from a room says nothing about the icon, so the file keeps it and its colour', () => {
  const { store } = opened(JSON.stringify({ nodes: [], edges: [], orden: { icon: 'star', iconColor: 'red' } }))
  store.arrived({ ...blank(), nodes: [card('a')] })
  expect(store.canvas.icon).toBe('star')
  expect(store.canvas.iconColor).toBe('red')
})
test('a plane written down after a room spoke does not take its own write for news, so nothing writes again', () => {
  vi.useFakeTimers()
  try {
    const { store, note } = opened(JSON.stringify({ nodes: [], edges: [], orden: { icon: 'star', iconColor: 'red' } }))
    store.arrived({ ...blank(), nodes: [card('a')] })
    vi.runOnlyPendingTimers()
    const revision = note.revision
    const text = note.text
    expect(JSON.parse(text).orden.iconColor).toBe('red')
    expect(store.follow()).toBe(false)
    vi.runOnlyPendingTimers()
    expect(vi.getTimerCount()).toBe(0)
    expect(note.revision).toBe(revision)
    expect(note.text).toBe(text)
  } finally {
    vi.useRealTimers()
  }
})
describe('a plane in a space somebody shared to read', () => {
  test('takes no edit at all', () => {
    const { store, note } = opened()
    store.readOnly = true
    draw(store, { ...store.canvas, nodes: [card('a')] })
    expect(store.canvas.nodes).toEqual([])
    expect(readCanvas(note.text).nodes).toEqual([])
    expect(note.dirty).toBe(false)
  })
  test('nor an undo or redo of what was done before it became read only', () => {
    const { store, note } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    store.undo()
    draw(store, { ...store.canvas, nodes: [card('b')] })
    store.readOnly = true
    const before = note.text
    store.undo()
    expect(ids(store.canvas)).toEqual(['b'])
    store.redo()
    expect(ids(store.canvas)).toEqual(['b'])
    expect(note.text).toBe(before)
  })
  test('while one nobody shared takes every edit', () => {
    const { store, note } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    expect(ids(store.canvas)).toEqual(['a'])
    store.part()
    expect(readCanvas(note.text).nodes).toHaveLength(1)
  })
})
describe('a gesture that edits as it goes', () => {
  test('is one step to take back, however many points the drag had', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b'), card('c')] })
    draw(store, { ...store.canvas, nodes: [card('a'), card('b')] }, 'rub:1')
    draw(store, { ...store.canvas, nodes: [card('a')] }, 'rub:1')
    store.undo()
    expect(ids(store.canvas)).toEqual(['a', 'b', 'c'])
    expect(store.canUndo).toBe(true)
  })
  test('a drag a pinch took over is taken back whole, and leaves nothing to redo', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b'), card('c')] })
    draw(store, { ...store.canvas, nodes: [card('a'), card('b')] }, 'rub:1')
    draw(store, { ...store.canvas, nodes: [card('a')] }, 'rub:1')
    expect(store.takeBack('rub:1')).toBe(true)
    expect(ids(store.canvas)).toEqual(['a', 'b', 'c'])
    expect(store.canRedo).toBe(false)
    expect(store.canUndo).toBe(true)
  })
  test('an undo ends the drag, so what the same drag does next is a step of its own', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] }, 'width')
    store.undo()
    expect(ids(store.canvas)).toEqual([])
    draw(store, { ...store.canvas, nodes: [card('b')] }, 'width')
    expect(store.canRedo).toBe(false)
    store.undo()
    expect(ids(store.canvas)).toEqual([])
    store.redo()
    expect(ids(store.canvas)).toEqual(['b'])
  })
  test('and only that drag, never one before it or what came after it', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b')] }, 'rub:1')
    expect(store.takeBack('rub:2')).toBe(false)
    draw(store, { ...store.canvas, nodes: [card('a'), card('b'), card('c')] })
    expect(store.takeBack('rub:1')).toBe(false)
    expect(ids(store.canvas)).toEqual(['a', 'b', 'c'])
  })
  test('and in a room it is the room that takes it back', () => {
    const { store } = opened()
    const shared = room()
    store.shared = shared
    draw(store, { ...store.canvas, nodes: [card('a')] }, 'rub:1')
    expect(store.takeBack('rub:1')).toBe(true)
    expect(shared.undone).toBe(1)
  })
  test('and a second drag is a second step', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b')] }, 'rub:1')
    draw(store, { ...store.canvas, nodes: [card('a')] }, 'rub:2')
    store.undo()
    expect(ids(store.canvas)).toEqual(['a', 'b'])
  })
  test('is in the file within ten seconds of writing without a rest, and never while the pen is down', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      const written = vi.spyOn(note, 'replace')
      for (let stroke = 0; stroke < 12; stroke++) {
        store.holding = true
        const before = written.mock.calls.length
        vi.advanceTimersByTime(900)
        expect(written).toHaveBeenCalledTimes(before)
        store.holding = false
        draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card(`s${stroke}`)] })
        vi.advanceTimersByTime(100)
      }
      expect(written).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
  test('writes the file once when undo and redo are held down, not on every step', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      for (const id of ['a', 'b', 'c', 'd']) {
        draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card(id)] })
      }
      vi.advanceTimersByTime(1300)
      const written = vi.spyOn(note, 'replace')
      store.undo()
      store.undo()
      store.undo()
      store.redo()
      expect(ids(store.canvas)).toEqual(['a', 'b'])
      expect(written).not.toHaveBeenCalled()
      vi.advanceTimersByTime(1300)
      expect(written).toHaveBeenCalledTimes(1)
      expect(ids(readCanvas(note.text))).toEqual(['a', 'b'])
    } finally {
      vi.useRealTimers()
    }
  })
  test('and writes it at once when the surface is being taken down', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      draw(store, { ...store.canvas, nodes: [card('a')] }, 'rub:1')
      store.part()
      expect(ids(readCanvas(note.text))).toEqual(['a'])
    } finally {
      vi.useRealTimers()
    }
  })
  test('a stroke finished writes nothing until the drawing stops', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      let writes = 0
      const replace = note.replace.bind(note)
      note.replace = (text: string) => {
        writes += 1
        replace(text)
      }
      for (let stroke = 0; stroke < 6; stroke++) {
        draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card(`s${stroke}`)] })
        vi.advanceTimersByTime(100)
      }
      expect(writes).toBe(0)
      expect(ids(store.canvas)).toHaveLength(6)
      vi.advanceTimersByTime(1300)
      expect(writes).toBe(1)
      expect(ids(readCanvas(note.text))).toHaveLength(6)
    } finally {
      vi.useRealTimers()
    }
  })
})
test('picked ink given another width (#432) widens every picked stroke, and one undo takes the drag back', async () => {
  const { sized } = await import('../../plane/src/api')
  const { store } = opened()
  const points = [{ x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }]
  const stroke = (id: string) => ({ id, tool: 'pen' as const, color: '#000000', size: 2, points })
  draw(store, { ...store.canvas, ink: [stroke('a'), stroke('b'), stroke('c')] })
  draw(store, sized(store.canvas, ['a', 'b'], 4), 'width:1')
  draw(store, sized(store.canvas, ['a', 'b'], 6), 'width:1')
  expect(store.canvas.ink.map((one) => one.size)).toEqual([6, 6, 2])
  store.undo()
  expect(store.canvas.ink.map((one) => one.size)).toEqual([2, 2, 2])
})
describe('the stroke eraser', () => {
  const line = (y: number) => ({
    id: `at${y}`,
    tool: 'pen' as const,
    color: 'ink' as const,
    size: 2,
    points: [0, 40].map((x) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
  })
  test('takes a line as far off as its width reaches, and leaves one further off', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, ink: [line(8), line(20)] })
    run.rub(store, [{ x: 20, y: 0 }], pens.eraser.stroke)
    expect(store.canvas.ink.map((stroke) => stroke.id)).toEqual(['at8', 'at20'])
    pens.rubbing({ strokeRub: 10 })
    run.rub(store, [{ x: 20, y: 0 }], pens.eraser.stroke)
    expect(store.canvas.ink.map((stroke) => stroke.id)).toEqual(['at20'])
  })
})
describe('a plane that is in a room', () => {
  test('sends what it changed to the room rather than remembering it here', () => {
    const { store } = opened()
    const held = room()
    store.shared = held
    draw(store, { ...store.canvas, nodes: [card('a')] })
    expect(held.pushed).toHaveLength(1)
    expect(ids(held.pushed[0] ?? blank())).toEqual(['a'])
    expect(store.canUndo).toBe(false)
    store.historyIs({ undo: true, redo: false })
    expect(store.canUndo).toBe(true)
    store.undo()
    expect(held.undone).toBe(1)
  })
  test('and still writes the file, so the plane is on this disk too', () => {
    const { store, note } = opened()
    store.shared = room()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    store.part()
    expect(ids(readCanvas(note.text))).toEqual(['a'])
  })
  test('takes on what the room says, and writes it down a moment later', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      store.shared = room()
      const before = note.text
      store.arrived({ ...store.canvas, nodes: [card('theirs', 400)], at: { theirs: 1000 } })
      expect(ids(store.canvas)).toEqual(['theirs'])
      expect(note.text).toBe(before)
      vi.advanceTimersByTime(1300)
      expect(ids(readCanvas(note.text))).toEqual(['theirs'])
    } finally {
      vi.useRealTimers()
    }
  })
  test('writes nothing at all when what arrived is what the file already said', () => {
    vi.useFakeTimers()
    try {
      const { store, note } = opened()
      store.arrived(store.canvas)
      vi.advanceTimersByTime(1300)
      expect(note.dirty).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})
const blank = (): Canvas => ({ nodes: [], edges: [], ink: [], at: {}, gone: {} })
describe('a plane written after it opens', () => {
  function drawnPlane(count: number): string {
    const plane = blank()
    plane.ink = Array.from({ length: count }, (_, at) => ({
      id: `s${String(at).padStart(4, '0')}`,
      tool: 'pen' as const,
      color: 'ink' as const,
      size: 3,
      points: Array.from({ length: 10 }, (__, step) => ({
        x: at * 10 + step,
        y: step,
        pressure: 0.5,
        tiltX: 0,
        tiltY: 0,
        t: step * 12,
      })),
    }))
    plane.at = Object.fromEntries(plane.ink.map((stroke) => [stroke.id, 1]))
    return writeCanvas(plane)
  }
  async function warmed() {
    for (let turn = 0; turn < 20; turn++) await new Promise((go) => setTimeout(go, 0))
  }
  function watched(note: InstanceType<typeof NoteDoc>) {
    const handed: { inserted: number; known: boolean }[] = []
    const replace = note.live.replace.bind(note.live)
    note.live.replace = (text, recorded, changes) => {
      handed.push({
        inserted: changes ? changes.reduce((sum, one) => sum + one.insert.length, 0) : text.length,
        known: changes !== undefined,
      })
      replace(text, recorded, changes)
    }
    return handed
  }
  test('hands the document the stroke drawn, not the plane', async () => {
    const { store, note } = opened(drawnPlane(300))
    await warmed()
    const handed = watched(note)
    const stroke = { ...store.canvas.ink[0]!, id: 'new' }
    draw(store, { ...store.canvas, ink: [...store.canvas.ink, stroke] })
    store.part()
    expect(handed).toHaveLength(1)
    expect(handed[0]?.known).toBe(true)
    expect(handed[0]?.inserted).toBeLessThan(note.text.length / 50)
    expect(note.text).toBe(writeCanvas(store.canvas))
    expect(note.live.text.toString()).toBe(note.text)
  })
  test('and the stroke rubbed out, from the middle of it', async () => {
    const { store, note } = opened(drawnPlane(300))
    await warmed()
    const handed = watched(note)
    draw(store, { ...store.canvas, ink: store.canvas.ink.filter((_, at) => at !== 150) })
    store.part()
    expect(handed[0]?.known).toBe(true)
    expect(handed[0]?.inserted).toBeLessThan(note.text.length / 50)
    expect(note.text).toBe(writeCanvas(store.canvas))
    expect(note.live.text.toString()).toBe(note.text)
  })
  test('a plane some other program wrote is compared once, and then the same way', async () => {
    const { store, note } = opened(JSON.stringify(JSON.parse(drawnPlane(50))))
    await warmed()
    const handed = watched(note)
    for (const id of ['one', 'two']) {
      const stroke = { ...store.canvas.ink[0]!, id }
      draw(store, { ...store.canvas, ink: [...store.canvas.ink, stroke] })
      store.part()
    }
    expect(handed.map((one) => one.known)).toEqual([false, true])
    expect(note.text).toBe(writeCanvas(store.canvas))
    expect(note.live.text.toString()).toBe(note.text)
  })
})
test('a card taken back by undo stays away when another program writes before the undo is written', () => {
  const { store, note } = opened()
  draw(store, { ...store.canvas, nodes: [card('mine')] })
  store.part()
  note.letGo()
  store.undo()
  const theirs = readCanvas(note.text)
  note.replace(writeCanvas({ ...theirs, nodes: [...theirs.nodes, card('theirs')] }))
  note.letGo()
  store.follow()
  expect(ids(store.canvas)).toEqual(['theirs'])
})
test('what a program that writes no times changed and deleted stands, beside what was drawn here since (#2538)', () => {
  const { store, note } = opened()
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  draw(store, { ...store.canvas, nodes: names.map((id, at) => card(id, at * 300)) })
  store.part()
  const early = note.text
  draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('g', 1800)] })
  store.part()
  const file = JSON.parse(note.text) as { nodes: { id: string; text: string }[] }
  const nodes = file.nodes.filter((node) => node.id !== 'e')
  const changed: Record<string, string> = { a: 'a changed', b: 'Before b', c: 'changed', d: 'Down' }
  for (const node of nodes) node.text = changed[node.id] ?? node.text
  const words = () => Object.fromEntries(store.canvas.nodes.map((node) => [node.id, 'text' in node && node.text]))
  const typed = (id: string) =>
    store.canvas.nodes.map((node) => (node.id === id ? { ...card(id, node.x), text: 'typed here' } : node))
  draw(store, { ...store.canvas, nodes: typed('f') })
  note.replace(JSON.stringify({ ...file, nodes }))
  store.follow()
  expect(words()).toEqual({ ...changed, f: 'typed here', g: 'g' })
  for (const unsaid of [early, '', note.text.slice(0, 200), '{"nodes":[]}']) {
    note.replace(unsaid)
    store.follow()
    expect(words()).toEqual({ ...changed, f: 'typed here', g: 'g' })
  }
})
test('a canvas another program cleared of every card is cleared, but for what was drawn here since', () => {
  const { store, note } = opened()
  draw(store, { ...store.canvas, nodes: [card('a'), card('b', 300)] })
  store.part()
  const cleared = JSON.stringify({ ...(JSON.parse(note.text) as object), nodes: [] })
  draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('since', 600)] })
  note.replace(cleared)
  store.follow()
  expect(ids(store.canvas)).toEqual(['since'])
})
describe('a version put back from the history (#533)', () => {
  function laterThanTheVersion() {
    const version = writeCanvas({ ...readCanvas(blankCanvas()), nodes: [card('kept')] })
    const { store, note } = opened(version)
    draw(store, { ...store.canvas, nodes: [card('later', 300)] })
    store.part()
    return { store, note, version }
  }
  test('is the plane, whole: what was deleted since is back, and what was drawn since goes', () => {
    const { store, note, version } = laterThanTheVersion()
    note.replace(version)
    note.restoredAt = note.revision
    store.follow()
    expect(ids(store.canvas)).toEqual(['kept'])
    expect(store.canvas.gone).toHaveProperty('later')
    expect(store.canvas.gone).not.toHaveProperty('kept')
  })
  test('and is one step undo takes back', () => {
    const { store, note, version } = laterThanTheVersion()
    note.replace(version)
    note.restoredAt = note.revision
    store.follow()
    store.undo()
    expect(ids(store.canvas)).toEqual(['later'])
  })
  test('goes to the room as what it changed', () => {
    const { store, note, version } = laterThanTheVersion()
    const shared = room()
    store.shared = shared
    note.replace(version)
    note.restoredAt = note.revision
    store.follow()
    expect(shared.pushed.map(ids)).toEqual([['kept']])
  })
  test('where the same words arrive from a sync instead, they are merged, as before', () => {
    const { store, note, version } = laterThanTheVersion()
    note.replace(version)
    store.follow()
    expect(ids(store.canvas)).toEqual(['later'])
  })
})
describe('undo while a room comes and goes (#2173)', () => {
  test('has nothing from before the room to take back once the room is gone', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('before')] })
    store.shared = room()
    draw(store, { ...store.canvas, nodes: [card('before'), card('in-the-room', 300)] })
    store.shared = null
    expect(store.canUndo).toBe(false)
    store.undo()
    expect(ids(store.canvas)).toEqual(['before', 'in-the-room'])
  })
  test('has nothing to take back in a room just joined', () => {
    const { store } = opened()
    store.shared = room()
    store.historyIs({ undo: true, redo: true })
    store.shared = room()
    expect(store.canUndo).toBe(false)
    expect(store.canRedo).toBe(false)
  })
  test('hands the room the steps of one drag as one step', () => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [card('a')] }))
    const shared = room()
    store.shared = shared
    for (const x of [10, 20, 30]) draw(store, { ...store.canvas, nodes: [card('a', x)] }, 'drag')
    draw(store, { ...store.canvas, nodes: [card('a', 40)] })
    expect(shared.hows).toEqual(['step', 'more', 'more', 'step'])
  })
})
describe('a rename the plane follows (#2173)', () => {
  const linked = (file: string): CanvasNode => ({
    id: 'f',
    type: 'file',
    file,
    x: 0,
    y: 0,
    width: 400,
    height: 400,
  })
  const renamed = (canvas: Canvas): Canvas => ({
    ...canvas,
    nodes: canvas.nodes.map((node) => (node.id === 'f' ? linked('New.md') : node)),
  })
  const files = (canvas: Canvas) => canvas.nodes.map((node) => (node.type === 'file' ? node.file : node.id))
  test('is no step undo takes back', () => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [linked('Old.md')] }))
    draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('a')] })
    store.relinked(renamed)
    store.undo()
    expect(files(store.canvas)).toEqual(['New.md'])
  })
  test('and the steps undo goes back to point at the new name too', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [linked('Old.md')] })
    draw(store, { ...store.canvas, nodes: [linked('Old.md'), card('a')] })
    store.relinked(renamed)
    store.undo()
    expect(files(store.canvas)).toEqual(['New.md'])
    store.undo()
    expect(files(store.canvas)).toEqual([])
    store.redo()
    expect(files(store.canvas)).toEqual(['New.md'])
  })
  test('goes to a room aside, where undo does not reach it', () => {
    const { store } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [linked('Old.md')] }))
    const shared = room()
    store.shared = shared
    store.relinked(renamed)
    expect(shared.hows).toEqual(['aside'])
  })
})
describe('an edit another window made meanwhile (#1847)', () => {
  function edited() {
    const { store, note } = opened(writeCanvas({ ...readCanvas(blankCanvas()), nodes: [card('a'), card('b', 300)] }))
    draw(store, { ...store.canvas, nodes: [{ ...card('a'), y: 200 }, card('b', 300)] })
    store.part()
    return { store, note }
  }
  async function elsewhere(note: InstanceType<typeof NoteDoc>, change: (nodes: CanvasNode[]) => CanvasNode[]) {
    const { stamped } = await import('@orden/markdown/canvas-merge')
    const theirs = readCanvas(note.text)
    note.replace(writeCanvas(stamped(theirs, { ...theirs, nodes: change(theirs.nodes) }, Date.now() + 60_000)))
  }
  const where = (canvas: Canvas) => Object.fromEntries(canvas.nodes.map((node) => [node.id, node.y]))
  test('stays when undo takes this window’s own edit back, and comes again with a redo', async () => {
    const { store, note } = edited()
    await elsewhere(note, (nodes) => nodes.map((node) => (node.id === 'b' ? { ...node, y: 500 } : node)))
    store.follow()
    expect(store.canUndo).toBe(true)
    store.undo()
    expect(where(store.canvas)).toEqual({ a: 0, b: 500 })
    store.redo()
    expect(where(store.canvas)).toEqual({ a: 200, b: 500 })
  })
  test('is not brought back by an undo when it deleted something', async () => {
    const { store, note } = edited()
    await elsewhere(note, (nodes) => nodes.filter((node) => node.id !== 'b'))
    store.follow()
    store.undo()
    expect(where(store.canvas)).toEqual({ a: 0 })
  })
  test('adds what it drew to every step undo goes back to', async () => {
    const { store, note } = edited()
    await elsewhere(note, (nodes) => [...nodes, card('c', 600)])
    store.follow()
    store.undo()
    expect(where(store.canvas)).toEqual({ a: 0, b: 0, c: 0 })
    expect(ids(store.canvas)).toEqual(['a', 'b', 'c'])
  })
})
test('ink pasted on its own lands centred on the pointer, as cards do', async () => {
  const { run } = await import('./actions')
  const { strokeBox } = await import('../../plane/src/api')
  const { store } = opened()
  const at = (x: number, y: number) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })
  const points = [at(0, 0), at(100, 0), at(100, 100)]
  const incoming = { nodes: [], edges: [], at: {}, gone: {} }
  const ink = [{ id: 's', tool: 'pen' as const, color: '#000000', size: 4, points }]
  run.paste(store, { ...incoming, ink }, '', { x: 1000, y: 2000 })
  const box = strokeBox(store.canvas.ink[0]!)
  expect(Math.round(box.x + box.width / 2)).toBe(1000)
  expect(Math.round(box.y + box.height / 2)).toBe(2000)
})
describe('words pasted onto a plane', () => {
  const blank = { nodes: [], edges: [], ink: [], at: {}, gone: {} }
  test('that are only an address become a link card', () => {
    const { store } = opened()
    run.paste(store, blank, 'https://example.com/a?b=c', { x: 0, y: 0 })
    expect(store.canvas.nodes).toMatchObject([{ type: 'link', url: 'https://example.com/a?b=c' }])
  })
  test('that begin with an address but say more stay words, all of them kept', () => {
    for (const text of [
      'https://example.com is where it is',
      'https://example.com\nhttps://example.org',
      'https://example.com\n\nsee above',
    ]) {
      const { store } = opened()
      run.paste(store, blank, text, { x: 0, y: 0 })
      expect(store.canvas.nodes).toMatchObject([{ type: 'text', text }])
    }
  })
})
describe('a card opened for writing out of several picked', () => {
  test('is the only one left picked', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b', 400)] })
    store.pickAll(['a', 'b'])
    expect(run.write(store, 'b')).toBe(true)
    expect(store.picked).toEqual(['b'])
    expect(store.editing).toBe('b')
  })
})
describe('a plane whose tab is switched away from and back', () => {
  test('can still take back what was drawn on it', () => {
    const { store, note, tab } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    store.part()
    const again = new CanvasStore(tab)
    again.undo()
    expect(again.canvas.nodes).toEqual([])
    again.part()
    expect(readCanvas(note.text).nodes).toEqual([])
  })
  test('but not past words that arrived while it was away', () => {
    const { store, note, tab } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    store.part()
    note.replace(writeCanvas({ ...readCanvas(note.text), nodes: [card('b')] }))
    const again = new CanvasStore(tab)
    again.undo()
    expect(ids(again.canvas)).toEqual(['b'])
  })
})
describe('something locked in place', () => {
  test('is never picked, alone or among others', () => {
    const { store } = opened()
    draw(store, locking({ ...store.canvas, nodes: [card('a'), card('b', 300)] }, ['a'], true))
    store.pick('a')
    expect(store.picked).toEqual([])
    store.pickAll(['a', 'b'])
    expect(store.picked).toEqual(['b'])
  })
  test('is let go when an unlock is taken back', () => {
    const { store } = opened()
    draw(store, locking({ ...store.canvas, nodes: [card('a')] }, ['a'], true))
    draw(store, locking(store.canvas, ['a'], false))
    store.pick('a')
    store.undo()
    expect(store.picked).toEqual([])
  })
  const view = (locked: string | null) => ({
    ...{ width: 800, height: 600, path: null, name: 'Board', palette: {} as never },
    ...{ onfind: () => undefined, onnarrow: () => undefined, again: () => undefined, drawn: () => null },
    ...{ narrowed: false, trusted: false, bare: locked !== null, locked },
  })
  const rows = (store: InstanceType<typeof CanvasStore>, locked: string | null) =>
    canvasMenu(store, { x: 10, y: 10 }, view(locked))
  const labels = (store: InstanceType<typeof CanvasStore>, locked: string | null) =>
    rows(store, locked).map((row) => row?.label)
  const press = (store: InstanceType<typeof CanvasStore>, locked: string | null, label: string) =>
    rows(store, locked)
      .find((row) => row?.label === label)
      ?.run()
  test('an export from its menu that fails says so, as every export does', async () => {
    const { busy } = await import('../../ui-kit/src/api')
    const { store } = opened()
    exporting.fails = true
    try {
      press(store, null, 'Export as PNG')
      await vi.waitFor(() => expect(busy.trouble).toBe('Exporting: the disk is full'))
    } finally {
      exporting.fails = false
      busy.clear()
    }
  })
  test('is cropped from the menu when it is a picture alone, keeps its width, and is one step back', async () => {
    const { store, tab } = opened()
    const { workspace } = await import('../../workspace/src/api')
    workspace.tabs = [tab]
    const photo: CanvasNode = { ...card('p'), type: 'file', file: 'assets/cat.png', width: 300, height: 200 }
    draw(store, { ...store.canvas, nodes: [photo, card('a', 400)] })
    const drawn = () => ({ src: 'blob:cat', naturalWidth: 900 }) as HTMLImageElement
    const offered = (path: string | null = '/space/Board.canvas') =>
      canvasMenu(store, { x: 10, y: 10 }, { ...view(null), path, drawn }).some((row) => row?.label === 'Crop')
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
  test('is locked from the menu of what is picked, and let go of', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a')] })
    store.pick('a')
    press(store, null, 'Lock')
    expect(store.canvas.nodes[0]?.locked).toBe(true)
    expect(store.picked).toEqual([])
  })
  test('is offered Unlock by its own menu, and nothing it cannot do, and is one step back', () => {
    const { store } = opened()
    draw(store, locking({ ...store.canvas, nodes: [card('a')] }, ['a'], true))
    expect(labels(store, 'a')).toContain('Unlock')
    expect(labels(store, 'a')).not.toContain('Lock')
    expect(labels(store, 'a')).not.toContain('Delete')
    press(store, 'a', 'Unlock')
    expect(store.canvas.nodes[0]?.locked).toBeUndefined()
    store.undo()
    expect(store.canvas.nodes[0]?.locked).toBe(true)
  })
  test('is left alone by both erasers rubbing over it', () => {
    const { store } = opened()
    const points = [0, 200].map((x) => ({ x, y: 30, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }))
    const ink = [{ id: 'ink', tool: 'pen' as const, color: 'ink', size: 2, points }]
    draw(store, locking({ ...store.canvas, nodes: [card('a')], ink }, ['a'], true))
    const before = store.canvas.nodes
    run.cut(store, [{ x: 100, y: 30 }], 20)
    run.rub(store, [{ x: 10, y: 30 }], 20)
    run.rub(store, [{ x: 190, y: 30 }], 20)
    expect(store.canvas.ink).toEqual([])
    expect(store.canvas.nodes).toBe(before)
  })
})
describe('a plane with something on it this app does not read', () => {
  const vault = () =>
    `${JSON.stringify(
      {
        nodes: [
          {
            id: 'x',
            type: 'excalidraw',
            x: 0,
            y: 0,
            width: 200,
            height: 100,
            file: 'D.excalidraw',
          },
          { ...card('a', 300), styleAttributes: { shape: 'pill' } },
        ],
        edges: [{ id: 'e', fromNode: 'x', toNode: 'a' }],
        metadata: { version: '1.0-1.0' },
      },
      null,
      '\t',
    )}\n`
  const file = (note: { text: string }) =>
    JSON.parse(note.text) as {
      nodes: { id: string; styleAttributes?: unknown }[]
      edges: { id: string }[]
      metadata?: unknown
    }
  test('keeps it all through an edit, written back with the edit in it', () => {
    const { store, note } = opened(vault())
    draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('b', 600)] })
    store.part()
    const written = file(note)
    expect(written.nodes.map((one) => one.id).sort()).toEqual(['a', 'b', 'x'])
    expect(written.nodes.find((one) => one.id === 'a')?.styleAttributes).toEqual({ shape: 'pill' })
    expect(written.edges.map((one) => one.id)).toEqual(['e'])
    expect(written.metadata).toEqual({ version: '1.0-1.0' })
  })
  test('takes what another app changed in the file, even with the reader’s edits open', () => {
    const { store, note } = opened(vault())
    draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('b', 600)] })
    store.part()
    const written = note.text
    const movedTo = (x: number) => {
      const file = JSON.parse(written) as { nodes: { id: string; x: number }[] }
      const drawing = file.nodes.find((one) => one.id === 'x')
      if (drawing) drawing.x = x
      return `${JSON.stringify(file, null, '\t')}\n`
    }
    draw(store, { ...store.canvas, nodes: [...store.canvas.nodes, card('c', 900)] })
    note.replace(movedTo(25))
    store.follow()
    note.replace(movedTo(50))
    store.follow()
    expect(store.canvas.extras?.nodes.get('x')?.x).toBe(50)
    expect(ids(store.canvas).sort()).toEqual(['a', 'b', 'c'])
  })
  test('and lets a card taken away take its own fields and its edges with it', () => {
    const { store, note } = opened(vault())
    draw(store, { ...store.canvas, nodes: [] })
    store.part()
    const written = file(note)
    expect(written.nodes.map((one) => one.id)).toEqual(['x'])
    expect(written.edges).toEqual([])
    expect(written.metadata).toEqual({ version: '1.0-1.0' })
  })
})
test('what is picked, asked by id answers what the list says, through every way of picking', () => {
  const { store } = opened(
    writeCanvas({
      ...readCanvas(blankCanvas()),
      nodes: [card('a'), card('b', 300), card('c', 600)],
    }),
  )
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
    expect(store.canUndo).toBe(undone !== null)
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
describe('ink deleted while picked', () => {
  const points = [{ x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }]
  const stroke = { id: 's', tool: 'pen' as const, color: '#000000', size: 2, points }
  test('is picked no more, however the delete came, so an undo brings it back unpicked', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, ink: [stroke] })
    store.pick('s')
    draw(store, { ...store.canvas, ink: [] })
    expect(store.picked).toEqual([])
    store.undo()
    expect(store.canvas.ink.map((one) => one.id)).toEqual(['s'])
    expect(store.picked).toEqual([])
  })
  test('and a card rubbed out of the plane in the same way', () => {
    const { store } = opened()
    draw(store, { ...store.canvas, nodes: [card('a'), card('b', 300)] })
    store.pickAll(['a', 'b'])
    draw(store, { ...store.canvas, nodes: [card('b', 300)] })
    expect(store.picked).toEqual(['b'])
  })
})
test('framing what is picked a picked arrow alone frames the two cards it joins, not the whole plane', () => {
  const { store } = opened()
  const far = { ...card('far', 20000), y: 20000 }
  draw(store, {
    ...store.canvas,
    nodes: [card('a'), card('b', 600), far],
    edges: [{ id: 'e', fromNode: 'a', toNode: 'b', label: 'pays' }],
  })
  store.pick('e')
  store.frame(800, 600)
  expect(store.camera.x).toBeCloseTo(425)
  expect(store.camera.y).toBeCloseTo(30)
})
describe('the menu of a canvas with thousands picked', () => {
  const view = {
    ...{ width: 800, height: 600, path: null, name: 'Board', palette: {} as never },
    ...{ onfind: () => undefined, onnarrow: () => undefined, again: () => undefined, drawn: () => null },
    ...{ narrowed: false, trusted: false, bare: false, locked: null },
  }
  const stores = new Map<number, InstanceType<typeof CanvasStore>>()
  function pickedAll(count: number) {
    const held = stores.get(count)
    if (held) return held
    const { store } = opened()
    const nodes = Array.from({ length: count }, (_, at) => card(`c${at}`, at * 300))
    const dot = (x: number) => ({ x, y: 500, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })
    const ink = Array.from({ length: count }, (_, at) => ({
      ...{ id: `s${at}`, tool: 'pen' as const, color: '#000', size: 2 },
      points: [dot(at), dot(at + 5)],
    }))
    draw(store, { ...store.canvas, nodes, ink })
    store.pickAll([...nodes.map((one) => one.id), ...ink.map((one) => one.id)])
    stores.set(count, store)
    return store
  }
  test('opens in time that grows with the pick, not its square', () => {
    const rows = linearly((count) => canvasMenu(pickedAll(count), { x: 10, y: 10 }, view), 4000)
    const labels = rows.map((row) => row?.label)
    expect(labels).toContain('Lock')
    expect(labels).not.toContain('Ungroup')
    expect(labels).not.toContain('Arrow at the end')
  })
})
