import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { blankPages } from '@orden/markdown/pages'
import Pages from '../../src/lib/pages/src/Pages.svelte'
import { PagesStore } from '../../src/lib/pages/src/store.svelte'
import { pages as shown } from '../../src/lib/pages/src/showing.svelte'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import { middleButton, penWidth } from '../../src/lib/pen-button/src/api'
import { workspace } from '../../src/lib/workspace/src/api'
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
beforeEach(() => {
  tools.choose('select')
  const wide = vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(1100)
  const tall = vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800)
  onTestFinished(() => {
    wide.mockRestore()
    tall.mockRestore()
  })
  const note = new NoteDoc(
    { kind: 'pages', path: '/space/Lecture.pages', name: 'Lecture.pages', text: blankPages(), dirty: false },
    () => undefined,
  )
  tab = new Tab(note, 'pane')
  host = document.createElement('div')
  document.body.append(host)
  const made = mount(Pages, { target: host, props: { tab, focused: true } })
  close = () => void unmount(made)
  flushSync()
  store().addPage()
  store().addPage()
  flushSync()
})
afterEach(() => {
  close()
  host.remove()
  getSelection()?.removeAllRanges()
})
function store(): PagesStore {
  const found = shown.of(tab.id) ?? CanvasStore.drawing(tab.note, [tab])
  if (!(found instanceof PagesStore)) throw new Error('no notebook store')
  return found
}
function plane(): HTMLElement {
  const found = host.querySelector<HTMLElement>('.pages')
  if (!found) throw new Error('no notebook')
  return found
}
function pointer(on: Element, type: string, x: number, y: number, buttons: number, id = 1) {
  const button = buttons & 4 ? 1 : 0
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons, button })
  Object.defineProperties(event, {
    pointerType: { value: 'mouse' },
    pointerId: { value: id },
    pressure: { value: buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  on.dispatchEvent(event)
  flushSync()
}
function linkOnFirstSheet(data: { url?: string; paper?: number }): HTMLElement {
  const sheet = host.querySelector('.sheet')
  if (!sheet) throw new Error('no sheet')
  const link = document.createElement('span')
  link.className = 'link live'
  if (data.url) link.dataset.url = data.url
  if (data.paper) link.dataset.paper = String(data.paper)
  sheet.append(link)
  return link
}
test('a click on an empty spot lets go of words chosen on a page', () => {
  const words = document.createElement('div')
  words.className = 'words live'
  words.textContent = 'kestrel over the hill'
  plane().append(words)
  const said = words.firstChild
  if (!said) throw new Error('no words')
  getSelection()?.setBaseAndExtent(said, 0, said, 'kestrel over the hill'.length)
  expect(getSelection()?.toString()).toBe('kestrel over the hill')
  pointer(plane(), 'pointerdown', 40, 40, 1)
  pointer(plane(), 'pointerup', 40, 40, 0)
  expect(getSelection()?.isCollapsed ?? true).toBe(true)
  words.remove()
})
test('a link to another page in the PDF turns to that page when clicked', () => {
  expect(store().showing).toBe(1)
  const link = linkOnFirstSheet({ paper: 3 })
  pointer(link, 'pointerdown', 200, 200, 1)
  pointer(link, 'pointerup', 200, 200, 0)
  expect(store().showing).toBe(3)
})
test('a link to the web opens its page when clicked', () => {
  const opened = vi.spyOn(workspace, 'openPage').mockImplementation(() => undefined as never)
  onTestFinished(() => opened.mockRestore())
  const link = linkOnFirstSheet({ url: 'https://orden.so/' })
  pointer(link, 'pointerdown', 200, 200, 1)
  pointer(link, 'pointerup', 200, 200, 0)
  expect(opened).toHaveBeenCalledTimes(1)
  expect(opened.mock.calls[0]?.[0]).toBe('https://orden.so/')
})
test('a drag that starts on a link pans and follows nothing', () => {
  const link = linkOnFirstSheet({ paper: 3 })
  pointer(link, 'pointerdown', 200, 400, 1)
  pointer(plane(), 'pointermove', 200, 300, 1)
  pointer(plane(), 'pointerup', 200, 300, 0)
  expect(store().showing).toBe(1)
})
test.each(['hand', 'lasso'])('the middle button set to %s follows a link when clicked, a pen in hand', (does) => {
  middleButton.set(does)
  tools.choose('draw')
  const ink = store().canvas.ink.length
  const link = linkOnFirstSheet({ paper: 3 })
  pointer(link, 'pointerdown', 200, 200, 4)
  pointer(link, 'pointerup', 200, 200, 0)
  expect(store().showing).toBe(3)
  expect(store().canvas.ink.length).toBe(ink)
  middleButton.set('hand')
})
test('a middle drag keeps Linux from pasting where it ends, a middle click does not', () => {
  for (const [away, kept] of [
    [2, true],
    [40, false],
  ] as const) {
    pointer(plane(), 'pointerdown', 200, 400, 4)
    pointer(plane(), 'pointermove', 200, 400 - away, 4)
    pointer(plane(), 'pointerup', 200, 400 - away, 0)
    const up = new MouseEvent('mouseup', { button: 1, bubbles: true, cancelable: true })
    expect(plane().dispatchEvent(up)).toBe(kept)
  }
})
function wheel(deltaX: number, deltaY: number) {
  plane().dispatchEvent(new WheelEvent('wheel', { deltaX, deltaY, bubbles: true, cancelable: true }))
  flushSync()
}
test('a scroll that comes to rest a little past the top of a page settles on it', async () => {
  store().turnTo(2)
  const aligned = store().top
  wheel(0, 24)
  expect(store().top).toBeGreaterThan(aligned)
  await idle(700)
  expect(store().top).toBeCloseTo(aligned, 3)
})
test('a scroll that comes to rest far from a page edge stays there', async () => {
  store().turnTo(2)
  const { top, camera } = store()
  wheel(0, 240)
  expect(store().top).toBe(top)
  await idle(700)
  expect(store().top).toBeCloseTo(top + 240 / camera.scale, 3)
})
test('a trackpad moves the page with the fingers, and takes up at once what a step of a wheel still owed', () => {
  store().turnTo(2)
  const { top, camera } = store()
  wheel(0, 240)
  wheel(0, 7)
  expect(store().top).toBeCloseTo(top + 247 / camera.scale, 3)
  wheel(0, 7)
  expect(store().top).toBeCloseTo(top + 254 / camera.scale, 3)
})
test('a sideways scroll leaves the page where it is, up and down', async () => {
  store().turnTo(2)
  const aligned = store().top
  store().camera = store().held({ ...store().camera, y: store().camera.y + 20 / store().camera.scale })
  const rested = store().top
  wheel(30, 0)
  await idle(700)
  expect(store().top).toBe(rested)
  expect(rested).not.toBeCloseTo(aligned, 3)
})
test.each([
  ['page', 0.5, 2],
  ['page', 4, 2],
  ['screen', 0.5, 4],
  ['screen', 4, 0.5],
])('a pen the same on the %s at %sx writes %s wide in a notebook', (does, scale, kept) => {
  onTestFinished(() => penWidth.set('page'))
  penWidth.set(does)
  tools.choose('draw')
  const [sheet] = store().pages
  if (!sheet) throw new Error('no sheet')
  store().camera = { x: sheet.x + sheet.width / 2, y: sheet.y + sheet.height / 2, scale }
  flushSync()
  pointer(plane(), 'pointerdown', 550, 400, 1)
  for (let step = 1; step <= 6; step++) pointer(plane(), 'pointermove', 550 + step * 8, 400 + (step % 2) * 3, 1)
  pointer(plane(), 'pointerup', 598, 400, 0)
  expect(store().canvas.ink.at(-1)?.size).toBe(kept)
})
