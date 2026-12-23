import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { type CanvasNode as Card, emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { emptyPages } from '@orden/markdown/pages'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { pens } from '../../src/lib/canvas/src/pens.svelte'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import Pages from '../../src/lib/pages/src/Pages.svelte'
import { elapse, settle } from './settle'

const stored = vi.hoisted(() => ({ pictures: 0 }))
vi.mock('../../src/lib/workspace/src/api', async (actual) => ({
  ...(await actual<typeof import('../../src/lib/workspace/src/api')>()),
  storeImage: () => {
    stored.pictures += 1
    return Promise.resolve('/space/assets/shot.png')
  },
}))
Element.prototype.hasPointerCapture = () => false
let host: HTMLElement
let store: CanvasStore
let close: () => void
let later = 0
const line = [0, 1, 2, 3, 4].map((step) => ({ x: 100 + step * 10, y: 100, pressure: 0.5, tiltX: 0, tiltY: 0, t: step }))
const text = (id: string, x: number, y: number, words: string): Card => ({
  id,
  type: 'text',
  x,
  y,
  width: 200,
  height: 100,
  text: words,
})
const plane = () => host.querySelector<HTMLElement>('.canvas, .pages')!
const drawn = () => store.canvas.ink.filter((one) => one.id !== 's')
const width = (at: number) => {
  const xs = drawn()[at]?.points.map((point) => point.x) ?? []
  return Math.max(...xs) - Math.min(...xs)
}
function open(kind: 'canvas' | 'pages') {
  later += 1000
  const ink = [{ id: 's', tool: 'pen' as const, color: '#000000', size: 4, points: line }]
  const blank = kind === 'canvas' ? emptyCanvas() : emptyPages('a4')
  const name = `Board.${kind}`
  const note = new NoteDoc(
    { kind, path: `/space/${name}`, name, text: writeCanvas({ ...blank, ink }), dirty: false },
    () => undefined,
  )
  const tab = new Tab(note, 'pane')
  host = document.body.appendChild(document.createElement('div'))
  const shown = mount(kind === 'canvas' ? Canvas : Pages, { target: host, props: { tab, focused: true } })
  close = () => void unmount(shown, { outro: false })
  flushSync()
  store = CanvasStore.drawing(note, [tab])!
}
function pointer(
  type: string,
  id: number,
  kind: string,
  x: number,
  y: number,
  buttons: number,
  on: EventTarget = plane(),
) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons })
  Object.defineProperties(event, {
    pointerType: { value: kind },
    pointerId: { value: id },
    timeStamp: { value: event.timeStamp + later },
    pressure: { value: buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  on.dispatchEvent(event)
  flushSync()
}
function stroke(kind: string, id: number, y: number, lift: 'pointerup' | 'pointercancel' | null = 'pointerup') {
  pointer('pointerdown', id, kind, 100, y, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', id, kind, x, y, 1)
  if (lift) pointer(lift, id, kind, 210, y, 0)
}
function key(type: string, one: string, ctrlKey = false) {
  plane().dispatchEvent(new KeyboardEvent(type, { key: one, ctrlKey, bubbles: true, cancelable: true }))
  flushSync()
}
beforeEach(() => {
  stored.pictures = 0
  for (const key of ['orden:pen-seen', 'orden:finger-draws']) {
    localStorage.removeItem(key)
    window.dispatchEvent(new StorageEvent('storage', { key }))
  }
  tools.choose('select')
  pens.keep({ area: true })
})
afterEach(() => {
  close()
  document.body.replaceChildren()
})
describe.each(['canvas', 'pages'] as const)('on a %s', (kind) => {
  beforeEach(() => open(kind))
  test('a stroke ends where the pen lifted, and one whose lift never comes or is cancelled is kept', () => {
    tools.choose('draw')
    stroke('pen', 1, 300)
    expect(width(0)).toBeCloseTo(110, 0)
    stroke('pen', 2, 340, null)
    stroke('pen', 3, 380, 'pointercancel')
    stroke('pen', 4, 420)
    expect(drawn()).toHaveLength(4)
    expect(width(3)).toBeCloseTo(110, 0)
  })
  test('a line the pen is drawing when its tab goes is kept', () => {
    tools.choose('draw')
    stroke('pen', 1, 300, null)
    close()
    close = () => undefined
    pointer('pointerup', 1, 'pen', 200, 300, 0, document.body)
    expect(drawn()).toHaveLength(1)
    expect(width(0)).toBeCloseTo(100, 0)
  })
  test('a hand resting beside the pen neither moves the view nor breaks what the pen does', () => {
    store.camera = { x: 100, y: 200, scale: 1 }
    store.pickAll(['s'])
    flushSync()
    const before = store.camera
    pointer('pointerdown', 2, 'touch', 400, 400, 1)
    pointer('pointerdown', 3, 'touch', 440, 400, 1)
    pointer('pointermove', 3, 'touch', 480, 416, 1)
    expect(store.camera.scale).not.toBe(1)
    pointer('pointermove', 1, 'pen', 10, 10, 0)
    expect(store.camera).toEqual(before)
    expect(store.picked).toEqual(['s'])
    tools.choose('draw')
    pointer('pointerdown', 1, 'pen', 100, 200, 1)
    for (let x = 110; x <= 200; x += 10) {
      pointer('pointermove', 1, 'pen', x, 200, 1)
      pointer('pointermove', 3, 'touch', 480 + x, 416, 1)
    }
    pointer('pointerup', 3, 'touch', 600, 416, 0)
    pointer('pointerup', 1, 'pen', 200, 200, 0)
    expect(store.camera).toEqual(before)
    expect(drawn()).toHaveLength(1)
    expect(width(0)).toBeCloseTo(100, 0)
  })
  test('what a finger rubbed out comes back when the system takes the touch for a palm', () => {
    tools.choose('draw')
    stroke('mouse', 1, 250)
    const before = JSON.stringify(drawn())
    tools.choose('erase')
    for (const lift of ['pointercancel', 'pointerup']) {
      pointer('pointerdown', 5, 'touch', 150, 240, 1)
      for (let y = 244; y <= 260; y += 4) pointer('pointermove', 5, 'touch', 150, y, 1)
      pointer(lift, 5, 'touch', 150, 260, 0)
      expect(JSON.stringify(drawn()) === before).toBe(lift === 'pointercancel')
    }
  })
  test('ink deleted by the key is picked no more, and an undo brings it back', () => {
    store.pickAll(['s'])
    flushSync()
    key('keydown', 'Delete')
    expect([store.canvas.ink, store.picked]).toEqual([[], []])
    store.undo()
    flushSync()
    expect(store.canvas.ink.map((one) => one.id)).toEqual(['s'])
    expect(store.picked).toEqual([])
  })
  test('a cut in the find field leaves the card it found on the plane', () => {
    store.edit((canvas) => ({ ...canvas, nodes: [...canvas.nodes, text('a', 0, 0, 'invoice')] }))
    flushSync()
    key('keydown', 'f', true)
    const field = host.querySelector<HTMLInputElement>('.find input')!
    field.value = 'invoice'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    flushSync()
    expect(host.querySelector('.find .tally')?.textContent).toBe('1 of 1')
    field.dispatchEvent(new Event('cut', { bubbles: true, cancelable: true }))
    flushSync()
    expect(store.canvas.nodes.some((node) => node.id === 'a')).toBe(true)
  })
})
test('the marks of a card are there only while the pointer is over it, whichever of the two moved', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  open('canvas')
  store.edit((canvas) => ({ ...canvas, nodes: [text('a', 0, 0, 'one'), text('b', 0, 400, 'two')] }))
  const looksAt = async (y: number) => {
    store.camera = { x: 0, y, scale: 1 }
    flushSync()
    await elapse(400)
  }
  await looksAt(0)
  const marks = () => [...host.querySelectorAll<HTMLElement>('.port')].map((one) => one.style.top)
  const [ofA, ofB] = [
    ['0px', '50px', '100px', '50px'],
    ['400px', '450px', '500px', '450px'],
  ]
  pointer('pointermove', 1, 'mouse', 100, 50, 0)
  expect(marks()).toEqual(ofA)
  await looksAt(400)
  expect(marks()).toEqual(ofB)
  await looksAt(200)
  expect(marks()).toEqual([])
  store.edit((canvas) => ({ ...canvas, nodes: [text('a', 0, 200, 'one')] }))
  flushSync()
  expect(marks()).toEqual(['200px', '250px', '300px', '250px'])
  pointer('pointerleave', 1, 'mouse', 100, 50, 0)
  expect(marks()).toEqual([])
})
test('a press on the words of a page is the browser’s, also while a text is written, and one beside lets go of them', () => {
  open('pages')
  const layer = host.querySelector('.sheet')!.appendChild(document.createElement('div'))
  layer.className = 'words live'
  const words = layer.appendChild(document.createElement('div'))
  words.textContent = 'the kestrel'
  Object.assign(document, { caretPositionFromPoint: () => ({ offsetNode: words.firstChild, offset: 2 }) })
  onTestFinished(() => void Reflect.deleteProperty(document, 'caretPositionFromPoint'))
  for (const editing of [null, 'x']) {
    getSelection()?.selectAllChildren(layer)
    for (const [on, kept] of [
      [words, 'the kestrel'],
      [plane(), ''],
    ] as const) {
      store.editing = editing
      pointer('pointerdown', 1, 'mouse', 300, 300, 1, on)
      expect(String(getSelection())).toBe(kept)
      pointer('pointerup', 1, 'mouse', 300, 300, 0, on)
    }
  }
})
describe('on a canvas', () => {
  beforeEach(() => open('canvas'))
  const twice = () => {
    for (const detail of [1, 2]) {
      pointer('pointerdown', 5, 'touch', 300, 300, 1)
      pointer('pointerup', 5, 'touch', 300, 300, 0)
      plane().dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
      flushSync()
    }
  }
  const doubleClick = () => {
    plane().dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 300, clientY: 300 }))
    flushSync()
  }
  test.each([
    ['select', false, true],
    ['select', true, false],
    ['hand', false, false],
    ['lasso', false, false],
  ] as const)('an empty canvas, %s in hand, read only %s, says two presses write: %s', (tool, readOnly, writes) => {
    for (const pressed of [doubleClick, twice]) {
      store.edit(() => emptyCanvas())
      store.editing = null
      tools.choose(tool)
      store.readOnly = readOnly
      flushSync()
      const hint = host.querySelector<HTMLElement>('.hint')
      expect(hint !== null && !hint.inert).toBe(writes)
      pressed()
      expect(store.canvas.nodes.map((node) => node.type)).toEqual(writes ? ['text'] : [])
    }
  })
  test('two quick dots of a finger both stay, and two taps that draw nothing are an undo', () => {
    tools.choose('draw')
    twice()
    expect(drawn()).toHaveLength(2)
    tools.choose('select')
    twice()
    expect(drawn()).toHaveLength(1)
  })
  test('a slow pan keeps what is picked', () => {
    store.pickAll(['s'])
    flushSync()
    key('keydown', ' ')
    pointer('pointerdown', 1, 'mouse', 300, 300, 1)
    for (let x = 301; x <= 360; x++) pointer('pointermove', 1, 'mouse', x, 300, 1)
    pointer('pointerup', 1, 'mouse', 360, 300, 0)
    key('keyup', ' ')
    expect(store.picked).toEqual(['s'])
  })
  test('a held space pans until it is let go or the window loses the keyboard', () => {
    const dragged = () => {
      const was = store.camera.x
      pointer('pointerdown', 1, 'mouse', 300, 300, 1)
      for (let x = 320; x <= 500; x += 20) pointer('pointermove', 1, 'mouse', x, 300, 1)
      pointer('pointerup', 1, 'mouse', 500, 300, 0)
      return store.camera.x !== was
    }
    key('keydown', ' ')
    expect(dragged()).toBe(true)
    key('keyup', ' ')
    expect(dragged()).toBe(false)
    key('keydown', ' ')
    window.dispatchEvent(new FocusEvent('blur'))
    flushSync()
    expect(dragged()).toBe(false)
  })
  test('cells copied from a spreadsheet paste as words, and a picture alone as a picture', async () => {
    vi.useFakeTimers()
    onTestFinished(() => void vi.useRealTimers())
    const pasted = async (said: Record<string, string>) => {
      const event = new Event('paste', { bubbles: true, cancelable: true })
      const files = [new File(['png'], 'image.png', { type: 'image/png' })]
      Object.defineProperty(event, 'clipboardData', {
        value: {
          types: [...Object.keys(said), 'Files'],
          files,
          items: [],
          getData: (type: string) => said[type] ?? '',
        },
      })
      plane().dispatchEvent(event)
      await settle()
      vi.advanceTimersByTime(2000)
    }
    await pasted({ 'text/plain': 'Name\tCount', 'text/html': '<table><tr><td>Name</td><td>Count</td></tr></table>' })
    expect([stored.pictures, store.canvas.nodes.map((node) => node.type)]).toEqual([0, ['text']])
    await pasted({ 'text/html': '<img src="x.png">' })
    expect(stored.pictures).toBe(1)
  })
})
