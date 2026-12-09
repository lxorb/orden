import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { nibFor, pens } from '../../src/lib/canvas/src/pens.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { penButton } from '../../src/lib/pen-button/src/api'
import { penWidth } from '../../src/lib/pen-button/src/api'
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
const line = [0, 1, 2, 3, 4, 5, 6].map((step) => ({
  x: 100 + step * 10,
  y: 100,
  pressure: 0.5,
  tiltX: 0,
  tiltY: 0,
  t: step,
}))
beforeEach(() => {
  pens.rubbing({ whole: false })
  pens.set({ size: 2 })
  const ink = [{ id: 'kept', tool: 'pen' as const, color: '#000000', size: 2, points: line }]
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
  tab.camera = { x: 0, y: 0, scale: 1 }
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
interface Press {
  kind?: string
  button?: number
  buttons: number
}
function pointer(type: string, x: number, y: number, press: Press, id = 1) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: press.button ?? 0 })
  Object.defineProperties(event, {
    pointerType: { value: press.kind ?? 'pen' },
    pointerId: { value: id },
    buttons: { value: press.buttons },
    pressure: { value: press.buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  host.querySelector('.canvas')?.dispatchEvent(event)
  flushSync()
}
const PEN = { buttons: 1 }
const MOVING = { button: -1, buttons: 1 }
const ERASER_DOWN = { button: 5, buttons: 32 }
const ERASER_MOVING = { button: -1, buttons: 32 }
const LIFTED = { buttons: 0 }
function scribble(at: { x: number; y: number }) {
  pointer('pointerdown', at.x, at.y, PEN)
  for (let step = 1; step <= 6; step++) pointer('pointermove', at.x + step * 8, at.y + (step % 2) * 3, MOVING)
  pointer('pointerup', at.x + 48, at.y, LIFTED)
}
const at = (x: number, y: number) => {
  const camera = tab.camera ?? { x: 0, y: 0, scale: 1 }
  return { x: (x - camera.x) * camera.scale, y: (y - camera.y) * camera.scale }
}
test.each([0.25, 0.5, 1, 2, 4])('a pen writes as wide as it is set at %sx, as notebooks do (#1739)', (scale) => {
  tools.choose('draw')
  tab.camera = { x: 0, y: 0, scale }
  flushSync()
  scribble(at(300, 300))
  const written = store().canvas.ink.at(-1)
  expect(written?.id).not.toBe('kept')
  expect(written?.size).toBe(2)
})
test.each([
  ['pen', 0.25, 2, 8],
  ['pen', 1, 2, 2],
  ['pen', 4, 2, 0.5],
  ['highlighter', 0.25, 18, 72],
  ['highlighter', 4, 18, 4.5],
] as const)('a %s the same on screen writes at %sx for the width it shows', (tool, scale, size, kept) => {
  onTestFinished(() => {
    penWidth.set('page')
    pens.set(nibFor('pen'))
  })
  penWidth.set('screen')
  pens.set({ ...nibFor(tool), size })
  tools.choose('draw')
  tab.camera = { x: 0, y: 0, scale }
  flushSync()
  scribble(at(300, 300))
  expect(store().canvas.ink.at(-1)).toMatchObject({ tool, size: kept })
  expect(store().canvas.ink.find((one) => one.id === 'kept')?.size).toBe(2)
})
test.each([
  ['stroke', true],
  ['area', false],
])('the %s eraser shows its reach while it rubs (#1737)', (_name, whole) => {
  pens.rubbing({ whole })
  tools.choose('erase')
  flushSync()
  expect(host.querySelector('.rubbing')).toBeNull()
  pointer('pointerdown', 400, 400, PEN)
  const shown = host.querySelector<HTMLElement>('.rubbing')
  expect(shown).not.toBeNull()
  expect(shown?.classList.contains('whole')).toBe(whole)
  expect(parseFloat(shown?.style.width ?? '0')).toBeGreaterThan(0)
  pointer('pointermove', 410, 400, MOVING)
  expect(host.querySelector('.rubbing')).not.toBeNull()
  pointer('pointerup', 410, 400, LIFTED)
  expect(host.querySelector('.rubbing')).toBeNull()
})
test('a pen whose barrel button is held when it lands rubs out instead of writing (#1736)', () => {
  pens.rubbing({ whole: true })
  tools.choose('draw')
  flushSync()
  const before = store().canvas.ink.length
  pointer('pointerdown', 130, 100, ERASER_DOWN)
  pointer('pointermove', 132, 100, ERASER_MOVING)
  expect(host.querySelector('.rubbing')).not.toBeNull()
  pointer('pointerup', 132, 100, LIFTED)
  expect(store().canvas.ink.some((one) => one.id === 'kept')).toBe(false)
  expect(store().canvas.ink.length).toBe(before - 1)
  expect(tools.which).toBe('draw')
})
test('a barrel button pressed in the middle of a stroke turns the pen into the eraser there (#1736)', () => {
  pens.rubbing({ whole: true })
  tools.choose('draw')
  flushSync()
  pointer('pointerdown', 130, 160, PEN)
  pointer('pointermove', 130, 140, MOVING)
  pointer('pointermove', 130, 120, ERASER_MOVING)
  pointer('pointermove', 130, 100, ERASER_MOVING)
  pointer('pointerup', 130, 100, LIFTED)
  expect(store().canvas.ink.some((one) => one.id === 'kept')).toBe(false)
})
test('the Android side button is the lasso when set so, and the eraser end beside it still rubs out (lxorb/orden-feedback#17)', () => {
  const penSide = vi.fn(() => true)
  vi.stubGlobal('__ORDEN_SYSTEM__', { penSide })
  penButton.set('lasso')
  pens.rubbing({ whole: true })
  tools.choose('draw')
  flushSync()
  const [first, ...rest] = [at(80, 80), at(180, 80), at(180, 120), at(80, 120)]
  pointer('pointerdown', first.x, first.y, ERASER_DOWN)
  for (const one of rest) pointer('pointermove', one.x, one.y, ERASER_MOVING)
  pointer('pointerup', first.x, first.y, LIFTED)
  expect(store().picked).toEqual(['kept'])
  expect(penSide).toHaveBeenCalledTimes(1)
  penSide.mockReturnValue(false)
  const on = at(130, 100)
  pointer('pointerdown', on.x, on.y, ERASER_DOWN)
  pointer('pointerup', on.x, on.y, LIFTED)
  expect(store().canvas.ink).toEqual([])
  penButton.set('erase')
  vi.unstubAllGlobals()
})
