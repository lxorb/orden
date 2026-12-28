import { afterEach, beforeEach, expect, test } from 'vitest'
import { layer, withoutPalms } from './api'

const HEARD = [
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'touchstart',
  'touchcancel',
  'click',
  'dblclick',
  'contextmenu',
]
let host: HTMLElement
let paper: HTMLElement
let bar: HTMLElement
let reached: string[]
let view: number
let dropped: number
let now: number
let leave: () => void
let heard: AbortController
beforeEach(() => {
  document.body.innerHTML = '<div id="host"><div id="paper"></div><div id="bar"></div></div><div id="beside"></div>'
  host = document.querySelector('#host')!
  paper = document.querySelector('#paper')!
  bar = document.querySelector('#bar')!
  reached = []
  view = 0
  dropped = 0
  now = 10_000
  heard = new AbortController()
  for (const type of HEARD) {
    window.addEventListener(
      type,
      (event) => {
        const { pointerType, pointerId } = event as PointerEvent
        reached.push(pointerType ? `${type} ${pointerType} ${pointerId}` : type)
      },
      { capture: true, signal: heard.signal },
    )
  }
  const hold = () => {
    const was = view
    return () => (view = was)
  }
  leave = withoutPalms({ host, paper, hold, drop: () => dropped++ })
  pen('pointermove', 0)
  now += 10_000
  reached = []
})
afterEach(() => {
  leave()
  heard.abort()
})
function sent(type: string, over: PropertyDescriptorMap, on: Element) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, { timeStamp: { value: now }, ...over })
  on.dispatchEvent(event)
  return event
}
function pen(type: string, buttons = 1, on: Element = paper) {
  sent(type, { pointerType: { value: 'pen' }, pointerId: { value: 1 }, buttons: { value: buttons } }, on)
}
const finger = (id: number, x = 0) => ({
  pointerType: { value: 'touch' },
  pointerId: { value: id },
  clientX: { value: x },
  clientY: { value: 0 },
})
const touch = (type: string, id = 2, x = 0, on: Element = paper) => sent(type, finger(id, x), on)
const touches = () => reached.filter((one) => !one.includes('pen'))

test('nothing on the window hears a touch that lands while the pen writes, however long the pen is still or gone', () => {
  pen('pointerdown')
  now += 5_000
  expect(touch('pointerdown').defaultPrevented).toBe(true)
  sent('touchstart', {}, paper)
  pen('pointerup', 0)
  now += 5_000
  touch('pointermove', 2, 300)
  touch('pointerup', 2, 300)
  touch('click')
  touch('contextmenu')
  sent('dblclick', {}, paper)
  expect(touches()).toEqual([])
})
test.each([
  ['hovers', () => pen('pointermove', 0)],
  ['has just lifted', () => ['pointerdown', 'pointerup'].forEach((type) => pen(type, 0))],
  ['hovers over what is beside the glass', () => pen('pointermove', 0, document.querySelector('#beside')!)],
])('a touch that lands while the pen %s is a palm, and one a while after is a finger', (_what, near) => {
  near()
  now += 400
  touch('pointerdown', 2)
  touch('pointerup', 2)
  expect(touches()).toEqual([])
  now += 200
  touch('pointerdown', 3)
  sent('touchstart', {}, paper)
  touch('pointermove', 3, 20)
  touch('pointerup', 3, 20)
  touch('click', 3)
  expect(touches()).toEqual([
    'pointerdown touch 3',
    'touchstart',
    'pointermove touch 3',
    'pointerup touch 3',
    'click touch 3',
  ])
})
test.each([
  ['comes near', () => pen('pointermove', 0)],
  ['lands', () => pen('pointerdown')],
])(
  'touches resting when the pen %s are cancelled, silent from there, and what they moved is put back',
  (_what, comes) => {
    touch('pointerdown', 2)
    view = 5
    touch('pointerdown', 3, 60)
    touch('pointermove', 3, 90)
    view = 9
    comes()
    expect(view).toBe(0)
    expect(dropped).toBe(1)
    expect(touches().slice(3)).toEqual(['touchcancel', 'pointercancel touch 2', 'touchcancel', 'pointercancel touch 3'])
    reached = []
    touch('pointermove', 2, 200)
    touch('pointerup', 2)
    touch('pointercancel', 3)
    expect(touches()).toEqual([])
  },
)
test('fingers that have travelled moved the view themselves, and it stays when the pen comes', () => {
  touch('pointerdown', 2)
  touch('pointerdown', 3, 60)
  touch('pointermove', 3, 160)
  view = 9
  pen('pointerdown')
  expect(view).toBe(9)
  expect(touches()).not.toContain('pointercancel touch 2')
})
test('a pen whose lift never arrived does not hold fingers back for good', () => {
  pen('pointerdown')
  now += 11_000
  touch('pointerdown', 2)
  expect(touches()).toEqual(['pointerdown touch 2'])
})
test('two fingers with no pen about are never held back', () => {
  touch('pointerdown', 2)
  touch('pointerdown', 3, 60)
  touch('pointermove', 3, 70)
  view = 9
  touch('pointerup', 2)
  touch('pointerup', 3)
  now += 10
  pen('pointerdown')
  expect(view).toBe(9)
  expect(touches()).toHaveLength(5)
})
test('a hand that has rested for long is cancelled, and the view stays where it has been taken since', () => {
  touch('pointerdown', 2)
  now += 20_000
  view = 9
  pen('pointermove', 0)
  expect(view).toBe(9)
  expect(dropped).toBe(1)
  expect(touches()).toEqual(['pointerdown touch 2', 'touchcancel', 'pointercancel touch 2'])
})
test('a button pressed beside a resting hand moves the view for good', () => {
  touch('pointerdown', 2)
  touch('pointerdown', 3, 0, bar)
  view = 9
  pen('pointermove', 0)
  expect(view).toBe(9)
  expect(dropped).toBe(1)
})
test('a touch whose lift never arrived is forgotten at the next first touch', () => {
  touch('pointerdown', 2)
  now += 60_000
  view = 5
  sent('pointerdown', { ...finger(3), isPrimary: { value: true } }, paper)
  view = 9
  pen('pointermove', 0)
  expect(view).toBe(5)
  expect(touches()).not.toContain('pointercancel touch 2')
})
test('a touch the system takes back as a palm leaves the view where it was, and what it opened', () => {
  touch('pointerdown', 2)
  view = 5
  touch('pointercancel', 2)
  expect(view).toBe(0)
  expect(dropped).toBe(0)
  view = 7
  pen('pointerdown')
  expect(view).toBe(7)
})
test('a finger on the bars is no palm, whatever the pen does', () => {
  pen('pointerdown')
  touch('pointerdown', 2)
  touch('pointerdown', 3, 0, bar)
  sent('touchstart', {}, bar)
  touch('pointerup', 3, 0, bar)
  touch('click', 3, 0, bar)
  expect(touches()).toEqual(['pointerdown touch 3', 'touchstart', 'pointerup touch 3', 'click touch 3'])
})
test('a palm closes no layer, and a finger beside it does', () => {
  let open = true
  const gone = layer(
    'app',
    true,
    () => (open = false),
    () => [bar],
  )
  pen('pointermove', 0)
  touch('pointerdown', 2)
  expect(open).toBe(true)
  now += 600
  touch('pointerdown', 3)
  expect(open).toBe(false)
  gone()
})
test('a glass that is gone hears nothing more', () => {
  leave()
  pen('pointerdown')
  touch('pointerdown', 2)
  expect(touches()).toEqual(['pointerdown touch 2'])
})
