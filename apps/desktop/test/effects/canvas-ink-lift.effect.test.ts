import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import { penButton } from '../../src/lib/pen-button/src/api'
import { menu } from '../../src/lib/ui-kit/src/api'

Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.hasPointerCapture = () => false
let host: HTMLElement
let tab: Tab
let close: () => void
const points = [0, 1, 2, 3, 4].map((step) => ({
  x: 100 + step * 10,
  y: 100,
  pressure: 0.5,
  tiltX: 0,
  tiltY: 0,
  t: step,
}))
beforeEach(() => {
  tools.choose('lasso')
  const ink = [{ id: 's', tool: 'pen' as const, color: '#000000', size: 4, points }]
  const note = new NoteDoc(
    {
      kind: 'canvas',
      path: '/space/Board.canvas',
      name: 'Board.canvas',
      text: writeCanvas({ ...emptyCanvas(), ink }),
      dirty: false,
    },
    () => undefined,
  )
  tab = new Tab(note, 'pane')
  host = document.createElement('div')
  document.body.append(host)
  const shown = mount(Canvas, { target: host, props: { tab, focused: true } })
  close = () => void unmount(shown)
  flushSync()
})
afterEach(() => {
  close()
  host.remove()
})
function store(): CanvasStore {
  const found = CanvasStore.drawing(tab.note, [tab])
  if (!found) throw new Error('no canvas store')
  return found
}
function pointer(type: string, id: number, kind: string, x: number, y: number, buttons: number, after = 0) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons })
  Object.defineProperties(event, {
    timeStamp: { value: event.timeStamp + after },
    pointerType: { value: kind },
    pointerId: { value: id },
    pressure: { value: buttons ? 0.5 : 0 },
  })
  host.querySelector('.canvas')?.dispatchEvent(event)
  flushSync()
}
test('picked ink dragged moves by as much as dragged, though a palm or a second finger lifts on the way', () => {
  store().pickAll(['s'])
  flushSync()
  pointer('pointerdown', 1, 'pen', 120, 100, 1)
  pointer('pointermove', 1, 'pen', 135, 100, 1)
  pointer('pointermove', 1, 'pen', 150, 100, 1)
  pointer('pointerdown', 2, 'touch', 400, 400, 1)
  pointer('pointerup', 2, 'touch', 400, 400, 0)
  pointer('pointermove', 1, 'pen', 165, 100, 1)
  pointer('pointermove', 1, 'pen', 180, 100, 1)
  pointer('pointerup', 1, 'pen', 180, 100, 0)
  const first = store().canvas.ink[0]?.points[0]
  expect(first?.x).toBeCloseTo(160)
  expect(first?.y).toBeCloseTo(100)
})
test('a stroke ends where the pen lifted, past the last place it was seen to move', () => {
  tools.choose('draw')
  pointer('pointerdown', 1, 'pen', 100, 300, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', 1, 'pen', x, 300, 1)
  pointer('pointerup', 1, 'pen', 210, 300, 0)
  const drawn = store().canvas.ink.at(-1)
  const xs = drawn?.points.map((point) => point.x) ?? []
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(110, 0)
})
test('a hand resting before the pen lands pans, zooms, turns and lets go of nothing, and the pen moves what was picked', () => {
  store().camera = { x: 10, y: 20, scale: 1 }
  store().pickAll(['s'])
  flushSync()
  const before = store().camera
  pointer('pointerdown', 2, 'touch', 400, 400, 1)
  pointer('pointermove', 2, 'touch', 404, 402, 1)
  pointer('pointerdown', 3, 'touch', 440, 400, 1)
  pointer('pointermove', 3, 'touch', 452, 416, 1)
  pointer('pointermove', 2, 'touch', 396, 380, 1)
  expect(store().camera.scale).not.toBe(1)
  expect(store().camera.turn ?? 0).not.toBe(0)
  pointer('pointerdown', 1, 'pen', 110, 80, 1)
  expect(store().camera).toEqual(before)
  expect(store().picked).toEqual(['s'])
  pointer('pointermove', 3, 'touch', 500, 480, 1)
  pointer('pointermove', 1, 'pen', 150, 80, 1)
  pointer('pointerup', 1, 'pen', 150, 80, 0)
  pointer('pointermove', 2, 'touch', 300, 300, 1)
  pointer('pointerdown', 4, 'touch', 420, 420, 1)
  pointer('pointermove', 4, 'touch', 380, 360, 1)
  expect(store().camera).toEqual(before)
  expect(store().canvas.ink[0]?.points[0]?.x).toBeCloseTo(140)
})
test('a hand resting on a card picks nothing once the pen comes', () => {
  tools.choose('select')
  const card = { id: 'c', type: 'text' as const, text: 'Card', x: 300, y: 300, width: 200, height: 100 }
  store().edit((canvas) => ({ ...canvas, nodes: [card] }))
  store().pickAll(['s'])
  flushSync()
  pointer('pointerdown', 2, 'touch', 400, 350, 1)
  expect(store().picked).toEqual(['c'])
  pointer('pointermove', 1, 'pen', 110, 80, 0)
  expect(store().picked).toEqual(['s'])
})
test('what the pen lassoed is still its to move after a hand rested on a card', () => {
  const was = penButton.does
  penButton.set('lasso')
  onTestFinished(() => penButton.set(was))
  tools.choose('draw')
  const card = { id: 'c', type: 'text' as const, text: 'Card', x: 300, y: 300, width: 200, height: 100 }
  store().edit((canvas) => ({ ...canvas, nodes: [card] }))
  flushSync()
  pointer('pointerdown', 1, 'pen', 80, 60, 3)
  for (const [x, y] of [
    [170, 60],
    [170, 140],
    [80, 140],
  ] as const) {
    pointer('pointermove', 1, 'pen', x, y, 3)
  }
  pointer('pointerup', 1, 'pen', 80, 60, 0)
  expect(store().picked).toEqual(['s'])
  pointer('pointerdown', 2, 'touch', 400, 350, 1, 1000)
  expect(store().picked).toEqual(['c'])
  pointer('pointermove', 1, 'pen', 120, 90, 0, 1100)
  pointer('pointerdown', 1, 'pen', 120, 90, 1, 1200)
  pointer('pointermove', 1, 'pen', 160, 90, 1, 1300)
  pointer('pointerup', 1, 'pen', 160, 90, 0, 1400)
  expect(store().canvas.ink).toHaveLength(1)
  expect(store().canvas.ink[0]?.points[0]?.x).toBeGreaterThan(130)
})
test('what was rubbed out under a resting hand is not picked again', () => {
  store().pickAll(['s'])
  flushSync()
  pointer('pointerdown', 2, 'touch', 600, 500, 1)
  store().edit((canvas) => ({ ...canvas, ink: [] }))
  pointer('pointermove', 1, 'pen', 500, 500, 0)
  expect(store().picked).toEqual([])
})
test('the menu a hand opened by resting goes when the pen comes', () => {
  pointer('pointerdown', 2, 'touch', 600, 500, 1)
  menu.show(new MouseEvent('contextmenu'), [{ label: 'Paste', dot: '#000000', run: () => undefined }])
  expect(menu.open).toBe(true)
  pointer('pointermove', 1, 'pen', 500, 500, 0)
  expect(menu.open).toBe(false)
})
test('two fingers still zoom a canvas while no pen is about', () => {
  store().camera = { x: 0, y: 0, scale: 1 }
  pointer('pointerdown', 2, 'touch', 300, 400, 1)
  pointer('pointerdown', 3, 'touch', 400, 400, 1)
  pointer('pointermove', 3, 'touch', 500, 400, 1)
  pointer('pointerup', 2, 'touch', 300, 400, 0)
  pointer('pointerup', 3, 'touch', 500, 400, 0)
  expect(store().camera.scale).toBeCloseTo(2)
  pointer('pointerdown', 1, 'pen', 110, 80, 1)
  expect(store().camera.scale).toBeCloseTo(2)
})
