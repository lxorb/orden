import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'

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
function pointer(type: string, id: number, kind: string, x: number, y: number, buttons: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons })
  Object.defineProperties(event, {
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
