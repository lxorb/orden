import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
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
let close: () => void
beforeEach(() => {
  vi.useFakeTimers()
  tools.choose('select')
  const card = { id: 'card', type: 'text' as const, text: 'words', x: 100, y: 100, width: 200, height: 120 }
  const note = new NoteDoc(
    {
      kind: 'canvas',
      path: '/space/Board.canvas',
      name: 'Board.canvas',
      text: writeCanvas({ ...emptyCanvas(), nodes: [card] }),
      dirty: false,
    },
    () => undefined,
  )
  const tab = new Tab(note, 'pane')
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
  vi.useRealTimers()
})
function pointer(type: string, kind: string, buttons = 0, after = 0) {
  const event = new MouseEvent(type, {
    bubbles: type !== 'pointerleave',
    clientX: 200,
    clientY: 150,
    button: buttons ? 0 : -1,
    buttons,
  })
  Object.defineProperties(event, {
    timeStamp: { value: Date.now() + after },
    pointerType: { value: kind },
    pointerId: { value: kind === 'touch' ? 3 : 2 },
    pressure: { value: buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  host.querySelector('.canvas')?.dispatchEvent(event)
  flushSync()
}
const marks = () => host.querySelectorAll('.port').length
test.each(['mouse', 'pen'])('the marks a hovering %s raises go when it leaves', (kind) => {
  pointer('pointermove', kind)
  expect(marks()).toBe(4)
  pointer('pointerleave', kind)
  expect(marks()).toBe(0)
})
test('a pen that falls silent without saying it left takes its marks with it', () => {
  pointer('pointermove', 'pen')
  expect(marks()).toBe(4)
  vi.advanceTimersByTime(1000)
  pointer('pointermove', 'pen')
  vi.advanceTimersByTime(1000)
  flushSync()
  expect(marks()).toBe(4)
  vi.advanceTimersByTime(1000)
  flushSync()
  expect(marks()).toBe(0)
})
test('a mouse at rest keeps its marks', () => {
  pointer('pointermove', 'mouse')
  vi.advanceTimersByTime(5000)
  flushSync()
  expect(marks()).toBe(4)
})
test('a lifted finger leaves none behind, and a palm under the hovering pen takes none away', () => {
  pointer('pointermove', 'pen')
  pointer('pointerdown', 'touch', 1)
  pointer('pointerup', 'touch')
  expect(marks()).toBe(4)
  pointer('pointerdown', 'touch', 1, 1000)
  pointer('pointerup', 'touch', 0, 1000)
  expect(marks()).toBe(0)
})
