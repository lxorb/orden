import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test } from 'vitest'
import { emptyPages } from '@orden/markdown/pages'
import Pages from '../../src/lib/pages/src/Pages.svelte'
import { writeCanvas } from '@orden/markdown/canvas'
import { CanvasStore } from '../../src/lib/canvas/src/store.svelte'
import { tools } from '../../src/lib/canvas/src/tools.svelte'
import { hand } from '../../src/lib/canvas/src/hand.svelte'
import { NoteDoc, Tab } from '../../src/lib/documents/src/api'
import { penButton } from '../../src/lib/pen-button/src/api'
import { menu } from '../../src/lib/ui-kit/src/api'
import { idle } from './settle'

Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.hasPointerCapture = () => false
Range.prototype.getBoundingClientRect = () => new DOMRect(200, 300, 40, 12)
let host: HTMLElement
let tab: Tab
let close: () => void
const points = [0, 1].map((step) => ({
  x: 100 + step * 40,
  y: 100,
  pressure: 0.5,
  tiltX: 0,
  tiltY: 0,
  t: step,
}))
beforeEach(() => {
  tools.choose('select')
  hand.penSeen = false
  hand.fingerDraws = false
  const ink = [{ id: 's', tool: 'pen' as const, color: '#000000', size: 2, points }]
  const note = new NoteDoc(
    {
      kind: 'pages',
      path: '/space/Notes.pages',
      name: 'Notes.pages',
      text: writeCanvas({ ...emptyPages('a4'), ink }),
      dirty: false,
    },
    () => undefined,
  )
  tab = new Tab(note, 'pane')
  host = document.createElement('div')
  document.body.append(host)
  const shown = mount(Pages, { target: host, props: { tab, focused: true } })
  close = () => void unmount(shown)
  flushSync()
})
afterEach(() => {
  close()
  host.remove()
})
function store(): CanvasStore {
  const found = CanvasStore.drawing(tab.note, [tab])
  if (!found) throw new Error('no notebook store')
  return found
}
function press(key: string, ctrlKey = false): KeyboardEvent {
  const plane = host.querySelector<HTMLElement>('.pages')
  if (!plane) throw new Error('no notebook')
  const event = new KeyboardEvent('keydown', {
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    ctrlKey,
    bubbles: true,
    cancelable: true,
  })
  plane.dispatchEvent(event)
  flushSync()
  return event
}
test('ink deleted with the Delete key is picked no more, and an undo brings it back unpicked', () => {
  store().pickAll(['s'])
  flushSync()
  press('Delete')
  expect(store().canvas.ink).toEqual([])
  expect(store().picked).toEqual([])
  store().undo()
  flushSync()
  expect(store().canvas.ink.map((one) => one.id)).toEqual(['s'])
  expect(store().picked).toEqual([])
})
test('Ctrl+D duplicates the picked ink, rather than putting the tab down', () => {
  store().pickAll(['s'])
  flushSync()
  const event = press('d', true)
  expect(event.defaultPrevented).toBe(true)
  expect(store().canvas.ink).toHaveLength(2)
  expect(store().picked).not.toContain('s')
})
test('and with nothing picked it leaves Ctrl+D to the app', () => {
  const event = press('d', true)
  expect(event.defaultPrevented).toBe(false)
  expect(store().canvas.ink).toHaveLength(1)
})
test('Ctrl+F with the find bar up takes the caret back to its field, the word chosen', () => {
  press('f', true)
  const field = host.querySelector<HTMLInputElement>('.find input')
  if (!field) throw new Error('no find field')
  field.value = 'kestrel'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  const plane = host.querySelector<HTMLElement>('.pages')
  plane?.focus()
  expect(document.activeElement).toBe(plane)
  press('f', true)
  expect(document.activeElement).toBe(field)
  expect([field.selectionStart, field.selectionEnd]).toEqual([0, 'kestrel'.length])
})
test('a notebook finds only what it draws: a label on a link between its cards is not counted', () => {
  const page = store().canvas.nodes[0]
  if (!page) throw new Error('no page')
  const card = (id: string, y: number) => ({
    id,
    type: 'text' as const,
    x: 0,
    y,
    width: 200,
    height: 60,
    text: `kestrel ${id}`,
  })
  store().edit((canvas) => ({
    ...canvas,
    nodes: [page, card('one', 100), card('two', 300)],
    edges: [{ id: 'link', fromNode: 'one', toNode: 'two', label: 'kestrel link' }],
  }))
  flushSync()
  press('f', true)
  const field = host.querySelector<HTMLInputElement>('.find input')
  if (!field) throw new Error('no find field')
  field.value = 'kestrel'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  expect(host.querySelector('.find .tally')?.textContent).toBe('1 of 2')
})
test("the find bar is the app's own, with all hits highlighted until that is turned off", () => {
  press('f', true)
  const bar = host.querySelector('.find .findbar')
  expect(bar).not.toBeNull()
  const marking = host.querySelector<HTMLButtonElement>('.find button[aria-label="Highlight all"]')
  if (!marking) throw new Error('no highlight toggle')
  expect(marking.getAttribute('aria-pressed')).toBe('true')
  marking.click()
  flushSync()
  expect(marking.getAttribute('aria-pressed')).toBe('false')
  const field = host.querySelector<HTMLInputElement>('.find input')
  field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
  flushSync()
  expect(document.activeElement).toBe(host.querySelector('.pages'))
})
test('Escape lets go of words chosen on a PDF page', () => {
  const plane = host.querySelector<HTMLElement>('.pages')
  if (!plane) throw new Error('no notebook')
  const words = document.createElement('div')
  words.className = 'words live'
  words.textContent = 'kestrel over the hill'
  plane.append(words)
  const said = words.firstChild
  if (!said) throw new Error('no words')
  getSelection()?.setBaseAndExtent(said, 0, said, 'kestrel over the hill'.length)
  expect(getSelection()?.toString()).toBe('kestrel over the hill')
  press('Escape')
  expect(getSelection()?.isCollapsed ?? true).toBe(true)
  words.remove()
})
function pointer(type: string, id: number, kind: string, x: number, y: number, buttons: number, at?: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, buttons })
  Object.defineProperties(event, {
    timeStamp: { value: at ?? event.timeStamp },
    pointerType: { value: kind },
    pointerId: { value: id },
    pressure: { value: buttons ? 0.5 : 0 },
    tiltX: { value: 0 },
    tiltY: { value: 0 },
  })
  host.querySelector('.pages')?.dispatchEvent(event)
  flushSync()
}
test('what a finger rubbed out comes back when the system cancels the touch as a palm', () => {
  tools.choose('draw')
  pointer('pointerdown', 2, 'mouse', 100, 250, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', 2, 'mouse', x, 250, 1)
  pointer('pointerup', 2, 'mouse', 200, 250, 0)
  const drawn = () => JSON.stringify(store().canvas.ink.filter((stroke) => stroke.id !== 's'))
  const before = drawn()
  tools.choose('erase')
  pointer('pointerdown', 5, 'touch', 150, 240, 1)
  for (let y = 244; y <= 260; y += 4) pointer('pointermove', 5, 'touch', 150, y, 1)
  pointer('pointercancel', 5, 'touch', 150, 260, 0)
  expect(drawn()).toBe(before)
  pointer('pointerdown', 6, 'touch', 150, 240, 1)
  for (let y = 244; y <= 260; y += 4) pointer('pointermove', 6, 'touch', 150, y, 1)
  pointer('pointerup', 6, 'touch', 150, 260, 0)
  expect(drawn()).not.toBe(before)
})
test('a pen stroke the browser cancels while the pen tip still writes goes on, as on a canvas', () => {
  tools.choose('draw')
  pointer('pointerdown', 3, 'pen', 100, 320, 1)
  for (let x = 110; x <= 150; x += 10) pointer('pointermove', 3, 'pen', x, 320, 1)
  pointer('pointercancel', 3, 'pen', 150, 320, 0)
  for (let x = 160; x <= 220; x += 10) pointer('pointermove', 3, 'pen', x, 320, 1)
  pointer('pointerup', 3, 'pen', 220, 320, 0)
  const drawn = store().canvas.ink.filter((stroke) => stroke.id !== 's')
  expect(drawn).toHaveLength(1)
  const xs = drawn[0]?.points.map((point) => point.x) ?? []
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(70)
})
test('a pen stroke the browser cancels ends where it was once the pen tip says nothing more', async () => {
  tools.choose('draw')
  pointer('pointerdown', 4, 'pen', 100, 360, 1)
  for (let x = 110; x <= 150; x += 10) pointer('pointermove', 4, 'pen', x, 360, 1)
  pointer('pointercancel', 4, 'pen', 150, 360, 0)
  await idle(400)
  pointer('pointermove', 4, 'pen', 200, 360, 1)
  pointer('pointerup', 4, 'pen', 200, 360, 0)
  const drawn = store().canvas.ink.filter((stroke) => stroke.id !== 's')
  expect(drawn).toHaveLength(1)
  const xs = drawn[0]?.points.map((point) => point.x) ?? []
  expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(50, 0)
})
test('a pen put down again after a cancelled stroke draws, rather than waiting on the old one', () => {
  tools.choose('draw')
  pointer('pointerdown', 7, 'pen', 100, 440, 1)
  for (let x = 110; x <= 150; x += 10) pointer('pointermove', 7, 'pen', x, 440, 1)
  pointer('pointercancel', 7, 'pen', 150, 440, 0)
  pointer('pointerdown', 8, 'pen', 100, 480, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', 8, 'pen', x, 480, 1)
  pointer('pointerup', 8, 'pen', 210, 480, 0)
  const drawn = store().canvas.ink.filter((stroke) => stroke.id !== 's')
  const wide = drawn.map(({ points }) => {
    const xs = points.map((point) => point.x)
    return Math.round(Math.max(...xs) - Math.min(...xs))
  })
  expect(wide).toEqual([50, 110])
})
test('a pen stroke whose lift never arrives is kept, and so is the next, as on a canvas', () => {
  tools.choose('draw')
  pointer('pointerdown', 7, 'pen', 100, 440, 1)
  for (let x = 110; x <= 150; x += 10) pointer('pointermove', 7, 'pen', x, 440, 1)
  pointer('pointerdown', 8, 'pen', 100, 480, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', 8, 'pen', x, 480, 1)
  pointer('pointerup', 8, 'pen', 200, 480, 0)
  expect(store().canvas.ink.filter((stroke) => stroke.id !== 's')).toHaveLength(2)
  tools.choose('erase')
  pointer('pointerdown', 9, 'pen', 100, 440, 1)
  for (let x = 110; x <= 160; x += 10) pointer('pointermove', 9, 'pen', x, 440, 1)
  pointer('pointerdown', 10, 'pen', 400, 700, 1)
  pointer('pointerup', 10, 'pen', 400, 700, 0)
  expect(store().canvas.ink.filter((stroke) => stroke.id !== 's')).toHaveLength(1)
})
test('the pen’s button pressed mid-line turns the line into rubbing out, as on a canvas', () => {
  tools.choose('draw')
  pointer('pointerdown', 6, 'pen', 100, 400, 1)
  for (let x = 110; x <= 150; x += 10) pointer('pointermove', 6, 'pen', x, 400, 1)
  for (let x = 160; x <= 200; x += 10) pointer('pointermove', 6, 'pen', x, 400, 33)
  pointer('pointerup', 6, 'pen', 200, 400, 0)
  expect(store().canvas.ink.filter((stroke) => stroke.id !== 's')).toHaveLength(0)
})
test('a hand resting before, while and after the pen writes leaves a notebook where it was, and two fingers still zoom', () => {
  tools.choose('draw')
  store().camera = { x: 100, y: 200, scale: 1 }
  flushSync()
  const before = store().camera
  pointer('pointerdown', 9, 'touch', 60, 300, 1)
  pointer('pointermove', 9, 'touch', 64, 304, 1)
  pointer('pointerdown', 10, 'touch', 100, 300, 1)
  pointer('pointermove', 10, 'touch', 130, 310, 1)
  expect(store().camera.scale).not.toBe(1)
  pointer('pointermove', 1, 'pen', 100, 200, 0)
  expect(store().camera).toEqual(before)
  pointer('pointerdown', 1, 'pen', 100, 200, 1)
  for (let x = 110; x <= 200; x += 10) {
    pointer('pointermove', 1, 'pen', x, 200, 1)
    pointer('pointermove', 10, 'touch', 130 + x, 310, 1)
  }
  pointer('pointerup', 1, 'pen', 200, 200, 0)
  pointer('pointermove', 9, 'touch', 200, 100, 1)
  pointer('pointerdown', 11, 'touch', 90, 320, 1)
  pointer('pointermove', 11, 'touch', 20, 20, 1)
  expect(store().camera).toEqual(before)
  expect(store().canvas.ink).toHaveLength(2)
  for (const id of [9, 10, 11]) pointer('pointerup', id, 'touch', 0, 0, 0)
  const later = new Event('later').timeStamp + 1_000
  for (const [type, id, x] of [
    ['pointerdown', 12, 100],
    ['pointerdown', 13, 200],
    ['pointermove', 13, 250],
  ] as const) {
    pointer(type, id, 'touch', x, 300, 1, later)
  }
  expect(store().camera.scale).toBeCloseTo(1.5)
})
test('what the pen lassoed on a page is still its to move after a hand rested beside it', () => {
  const was = penButton.does
  penButton.set('lasso')
  onTestFinished(() => penButton.set(was))
  tools.choose('select')
  store().camera = { x: 0, y: 0, scale: 1 }
  flushSync()
  const now = new Event('now').timeStamp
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
  pointer('pointerdown', 2, 'touch', 300, 350, 1, now + 1000)
  expect(store().picked).toEqual([])
  pointer('pointermove', 1, 'pen', 120, 90, 0, now + 1100)
  expect(store().picked).toEqual(['s'])
  tools.choose('draw')
  pointer('pointerdown', 1, 'pen', 120, 90, 1, now + 1200)
  pointer('pointermove', 1, 'pen', 160, 90, 1, now + 1300)
  pointer('pointerup', 1, 'pen', 160, 90, 0, now + 1400)
  expect(store().canvas.ink).toHaveLength(1)
  expect(store().canvas.ink[0]?.points[0]?.x).toBeCloseTo(140)
})
test('what was rubbed out under a resting hand is not picked again on a page', () => {
  store().pickAll(['s'])
  flushSync()
  pointer('pointerdown', 2, 'touch', 600, 500, 1)
  store().edit((canvas) => ({ ...canvas, ink: [] }))
  pointer('pointermove', 1, 'pen', 500, 500, 0)
  expect(store().picked).toEqual([])
})
test.each([0, 20_000])(
  'words a hand chose by resting %i ms are let go when the pen comes, and no menu opens',
  (rested) => {
    const words = document.createElement('div')
    words.className = 'words live'
    words.textContent = 'kestrel over the hill'
    host.querySelector('.column')?.append(words)
    const said = words.firstChild
    if (!said) throw new Error('no words')
    const now = new Event('now').timeStamp
    pointer('pointerdown', 2, 'touch', 200, 300, 1, now)
    getSelection()?.setBaseAndExtent(said, 0, said, 7)
    menu.show(new MouseEvent('contextmenu'), [{ label: 'Copy', dot: '#000000', run: () => undefined }])
    pointer('pointermove', 1, 'pen', 500, 500, 0, now + rested + 100)
    expect(menu.open).toBe(false)
    expect(getSelection()?.isCollapsed ?? true).toBe(true)
  },
)
test('a pen put down while a palm already rests on the page draws, as on a canvas', () => {
  tools.choose('draw')
  pointer('pointerdown', 9, 'touch', 60, 300, 1)
  pointer('pointermove', 9, 'touch', 64, 304, 1)
  pointer('pointerdown', 1, 'pen', 100, 200, 1)
  for (let x = 110; x <= 200; x += 10) pointer('pointermove', 1, 'pen', x, 200, 1)
  pointer('pointerup', 1, 'pen', 200, 200, 0)
  pointer('pointerup', 9, 'touch', 64, 304, 0)
  const drawn = store().canvas.ink.filter((stroke) => stroke.id !== 's')
  expect(drawn).toHaveLength(1)
  const xs = drawn[0]?.points.map((point) => point.x) ?? []
  expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(50)
})
