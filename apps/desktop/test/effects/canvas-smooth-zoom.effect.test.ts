import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { blankCanvas } from '@orden/markdown/canvas'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { graphPoint } from '../../src/lib/camera/src/api'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import { idle } from './settle'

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
let now = 1000
let next = 1
const waiting = new Map<number, FrameRequestCallback>()
function frame() {
  now += 1000 / 60
  const due = [...waiting.values()]
  waiting.clear()
  for (const run of due) run(now)
  flushSync()
}
beforeEach(() => {
  now = 1000
  waiting.clear()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((run) => {
    waiting.set(next, run)
    return next++
  })
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => void waiting.delete(id))
  tools.choose('select')
  const note = new NoteDoc(
    { kind: 'canvas', path: '/space/Board.canvas', name: 'Board.canvas', text: blankCanvas(), dirty: false },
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
  vi.restoreAllMocks()
})
const scale = () => tab.camera?.scale ?? 1
const under = (x: number, y: number) => graphPoint(tab.camera ?? { x: 0, y: 0, scale: 1 }, 0, 0, x, y)
function turned(init: WheelEventInit) {
  host
    .querySelector('.canvas')
    ?.dispatchEvent(new WheelEvent('wheel', { clientX: 300, clientY: 200, bubbles: true, cancelable: true, ...init }))
  flushSync()
}
test.each([
  ['a wheel notch with Ctrl', { deltaY: -100, ctrlKey: true }],
  ['a trackpad pinch', { deltaY: -6.5, ctrlKey: true }],
])('%s zooms smoothly, frame by frame, about the pointer', (_name, init) => {
  const at = under(300, 200)
  turned(init)
  expect(scale()).toBe(1)
  let before = 1
  const steps: number[] = []
  for (let one = 0; one < 120 && waiting.size; one++) {
    frame()
    steps.push(Math.log(scale() / before))
    before = scale()
    expect(under(300, 200).x).toBeCloseTo(at.x, 6)
    expect(under(300, 200).y).toBeCloseTo(at.y, 6)
  }
  const whole = Math.log(scale())
  expect(whole).toBeGreaterThan(0)
  expect(steps.filter((step) => step > 0).length).toBeGreaterThan(4)
  expect(Math.max(...steps)).toBeLessThan(whole * 0.5)
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(0)
})
test('quick notches add up and the canvas lands on all of them, with no step back', () => {
  for (let one = 0; one < 3; one++) {
    turned({ deltaY: -100, ctrlKey: true })
    frame()
  }
  let before = scale()
  for (let one = 0; one < 120 && waiting.size; one++) {
    frame()
    expect(scale()).toBeGreaterThanOrEqual(before)
    before = scale()
  }
  expect(scale()).toBeCloseTo(1.2 ** 3, 6)
})
const plane = () => host.querySelector<HTMLElement>('.plane')
const rested = () => idle(260)
test('at rest after a zoom the plane is no layer of its own, so it is drawn again sharp at the scale it rests at', async () => {
  turned({ deltaY: -100, ctrlKey: true })
  frame()
  expect(plane()?.classList.contains('moving')).toBe(true)
  for (let one = 0; one < 120 && waiting.size; one++) frame()
  await rested()
  flushSync()
  expect(scale()).toBeCloseTo(1.2, 6)
  expect(plane()?.classList.contains('moving')).toBe(false)
  for (let one = 0; one < 10; one++) frame()
  await rested()
  flushSync()
  expect(plane()?.classList.contains('moving')).toBe(false)
})
test('a pan alone keeps its layer, which is drawn at the scale it shows', async () => {
  turned({ deltaY: 7.5 })
  for (let one = 0; one < 10; one++) frame()
  await rested()
  flushSync()
  expect(scale()).toBe(1)
  expect(plane()?.classList.contains('moving')).toBe(true)
})
