import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test } from 'vitest'
import Canvas from '../../src/lib/canvas/src/Canvas.svelte'
import { blankCanvas } from '@orden/markdown/canvas'
import { pens } from '../../src/lib/canvas/src/pens.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { penWidth } from '../../src/lib/pen-button/src/api'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'

Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.hasPointerCapture = () => false
const WIDE = 20
let host: HTMLElement
let tab: Tab
let close: () => void
beforeEach(() => {
  tools.choose('draw')
  pens.set({ size: WIDE })
  const note = new NoteDoc(
    {
      kind: 'canvas',
      path: '/space/Board.canvas',
      name: 'Board.canvas',
      text: blankCanvas(),
      dirty: false,
    },
    () => undefined,
  )
  tab = new Tab(note, 'pane')
  tab.camera = { x: 0, y: 0, scale: 1 }
  host = document.createElement('div')
  document.body.append(host)
  const shown = mount(Canvas, {
    target: host,
    props: { tab, focused: true },
  })
  close = () => void unmount(shown)
  flushSync()
})
afterEach(() => {
  penWidth.set('page')
  close()
  host.remove()
})
function dot(): number {
  const svg = decodeURIComponent(host.querySelector<HTMLElement>('.canvas')?.style.cursor ?? '')
  return Number(/r="([\d.]+)"/.exec(svg)?.[1]) * 2
}
test.each([
  [1, WIDE],
  [2, WIDE * 2],
  [0.5, WIDE / 2],
])('at %sx the dot is as wide on the screen as the pen then writes', (scale, across) => {
  tab.camera = { x: 0, y: 0, scale }
  flushSync()
  expect(dot()).toBe(across)
})
test.each([0.25, 1, 4])('at %sx the dot keeps its width when the pen is the same on screen', (scale) => {
  penWidth.set('screen')
  tab.camera = { x: 0, y: 0, scale }
  flushSync()
  expect(dot()).toBe(WIDE)
})
