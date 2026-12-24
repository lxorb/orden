import { providePort, webPages } from '@orden/contracts'
import { flushSync } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { swipeChoice } from '../../src/lib/back-swipe/src/choice.svelte'
import { QUIET, SETTLE } from '../../src/lib/back-swipe/src/gesture'
import { swiping } from '../../src/lib/back-swipe/src/shown.svelte'
import { HOLD, listen, pageSaid, PLAYS, readFingers, touchpad } from '../../src/lib/back-swipe/src/swipes'

const world = vi.hoisted(() => ({
  pressed: [] as string[],
  shownIn: null as unknown as Map<string, unknown>,
}))
const { pressed } = world
const note = { id: 'n1', kind: 'note', paneId: 'p1', canGoBack: true, canGoForward: false }
const site = { id: 'w1', kind: 'web', paneId: 'p2', canGoBack: false, canGoForward: false }
const shownIn = (world.shownIn = new SvelteMap<string, unknown>())
vi.mock('../../src/lib/workspace/src/api', () => ({
  workspace: {
    get tabs() {
      return [...world.shownIn.values()]
    },
    showing: (pane: string) => world.shownIn.get(pane) ?? null,
    goBack: (id: string) => world.pressed.push(`back ${id}`),
    goForward: (id: string) => world.pressed.push(`forward ${id}`),
  },
}))
const PAGE = { ...webPages().of('w1'), back: true, forward: false, zoom: 2 }
providePort('web.pages', { ...webPages(), of: () => PAGE })
let stop: () => void
let words: HTMLElement
let clock = 1000
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 800, 600)
  clock += SETTLE + 1000
  pressed.length = 0
  shownIn.set('p1', note)
  shownIn.set('p2', site)
  swipeChoice.set(true)
  document.body.innerHTML = '<div data-pane="p1"><p>A note.</p></div><div data-pane="p2"><div class="hole"></div></div>'
  words = document.querySelector('p')!
  stop = listen()
})
afterEach(() => {
  stop()
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
function stamped<T extends Event>(event: T, more: Record<string, unknown> = {}): T {
  clock += 8
  for (const [name, value] of Object.entries({ timeStamp: clock, ...more })) {
    Object.defineProperty(event, name, { value })
  }
  return event
}
function sweep(steps: number, dx: number, init: WheelEventInit = {}, at: Element = words) {
  for (let one = 0; one < steps; one++) {
    at.dispatchEvent(stamped(new WheelEvent('wheel', { deltaX: dx, bubbles: true, cancelable: true, ...init })))
  }
  flushSync()
}
function touch(type: string, x: number) {
  const touches = type === 'touchend' || type === 'touchcancel' ? [] : [{ clientX: x, clientY: 300 }]
  words.dispatchEvent(stamped(new Event(type, { bubbles: true }), { touches }))
  flushSync()
}
function drag(from: number, to: number) {
  touch('touchstart', from)
  for (let x = from + 10; x <= to; x += 10) touch('touchmove', x)
}
function page(kind: 'wheel' | 'touch' | 'lift', steps: number, scrolls = false) {
  for (let at = 0; at < steps; at++) {
    pageSaid({ tab: 'w1', kind, dx: kind === 'lift' ? 0 : -10, dy: 0, at: at * 8, left: scrolls, right: scrolls })
  }
  flushSync()
}
function wait(ms: number) {
  clock += ms
  vi.advanceTimersByTime(ms)
  flushSync()
}
const letGo = () => wait(QUIET + 1)
const arrow = () => document.querySelector('.orden-swipe')
test('one long sweep is one step back, and the coast after it is nobody s', () => {
  sweep(40, -10)
  expect(arrow()?.classList.contains('armed')).toBe(true)
  expect(pressed).toEqual([])
  letGo()
  sweep(40, -10)
  letGo()
  expect(pressed).toEqual(['back n1'])
  clock += SETTLE + 1
  sweep(40, -10)
  letGo()
  expect(pressed).toHaveLength(2)
})
test.each([
  ['too short', () => sweep(12, -10)],
  ['the way there is nowhere to go', () => sweep(40, 10)],
  ['with a key held', () => sweep(40, -10, { shiftKey: true })],
  [
    'at the end of a scroll down',
    () => {
      sweep(10, 0, { deltaY: 10 })
      sweep(40, -10, { deltaY: 1 })
    },
  ],
  [
    'a surface kept for itself',
    () => {
      words.addEventListener('wheel', (event) => event.preventDefault(), { passive: false })
      sweep(40, -10)
    },
  ],
  [
    'what is under it can scroll by',
    () => {
      words.style.overflowX = 'auto'
      Object.defineProperties(words, {
        scrollWidth: { value: 2000 },
        clientWidth: { value: 500 },
        scrollLeft: { value: 300 },
      })
      sweep(40, -10)
    },
  ],
  ['a page took for itself', () => page('wheel', 20, true)],
  [
    'while it is switched off',
    () => {
      swipeChoice.set(false)
      sweep(40, -10)
    },
  ],
])('a sweep %s goes nowhere', (_, swept) => {
  swept()
  letGo()
  expect(pressed).toEqual([])
})
test('a finger goes back from the side of the pane alone, and its arrow fades where it was let go', () => {
  drag(300, 700)
  touch('touchend', 700)
  expect(pressed).toEqual([])
  drag(4, 404)
  const place = /translate\([^)]*\)/.exec(arrow()?.getAttribute('style') ?? '')?.[0]
  touch('touchend', 404)
  expect(pressed).toEqual(['back n1'])
  expect(place).toBeTruthy()
  expect(arrow()?.getAttribute('style')).toContain(place)
})
test('a swipe over a page steps its tab, also when the page went behind its picture on the way', () => {
  page('wheel', 4)
  sweep(25, -10, {}, document.querySelector('.hole')!)
  letGo()
  expect(pressed).toEqual(['back w1'])
})
test('a precision touchpad goes back as the fingers lift', () => {
  touchpad(2)
  sweep(40, -10)
  letGo()
  expect(pressed).toEqual([])
  touchpad(0)
  expect(pressed).toEqual(['back n1'])
  expect(readFingers({ fingers: 2 })).toBe(2)
  for (const wrong of [null, 2, {}, { fingers: -1 }, { fingers: 1.5 }]) expect(readFingers(wrong)).toBeNull()
})
const lifts = () => wait(HOLD)
test.each<[string, () => void, () => void]>([
  ['wheel that only leaned', () => sweep(4, -10), letGo],
  [
    'touchpad whose lift never comes',
    () => {
      touchpad(2)
      sweep(40, -10)
    },
    lifts,
  ],
  ['finger cancelled', () => drag(4, 404), () => touch('touchcancel', 404)],
  ['finger landing again', () => drag(4, 204), () => touch('touchstart', 300)],
  ['finger whose lift never comes', () => drag(4, 204), lifts],
  ['page whose end is never said', () => page('touch', 20), lifts],
  ['swipe switched off on the way', () => sweep(20, -10), () => swipeChoice.set(false)],
  [
    'tab closed on the way',
    () => {
      touchpad(2)
      sweep(40, -10)
    },
    () => {
      shownIn.delete('p1')
      flushSync()
      touchpad(0)
    },
  ],
])('a %s ends, steps nothing and leaves no arrow', (_, swept, ends) => {
  swept()
  expect(arrow()).not.toBeNull()
  ends()
  wait(PLAYS + 1)
  expect(arrow()).toBeNull()
  expect(swiping.tab).toBeNull()
  expect(pressed).toEqual([])
})
