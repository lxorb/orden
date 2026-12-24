import { flushSync } from 'svelte'
import { SvelteMap } from 'svelte/reactivity'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const showing = new SvelteMap<string, { id: string }>()
vi.mock('../../platform/src/tauri', () => ({ isDesktop: false, isMobile: false }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    tabs: [],
    showing: (pane: string) => showing.get(pane),
    goBack: () => undefined,
    goForward: () => undefined,
  },
}))
const { heard, listen, touchpad, HOLD, PLAYS } = await import('./swipes')
const { QUIET, SETTLE } = await import('./gesture')
const { swiping } = await import('./shown.svelte')
type Tab = import('../../workspace/src/api').Tab
type Source = import('./gesture').Source
const pane = document.createElement('div')
pane.dataset.pane = 'p'
document.body.append(pane)
pane.getBoundingClientRect = () => DOMRect.fromRect({ x: 0, y: 40, width: 800, height: 560 })
const tab = { id: 't', kind: 'note', paneId: 'p', canGoBack: true, canGoForward: true } as Tab
const NONE = { left: false, right: false }
let stop: () => void = () => undefined
let at = 0
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  showing.set('p', { id: 't' })
  stop = listen()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
})
function swipe(source: Source = 'touch') {
  for (let step = 0; step < 6; step++) {
    at += 8
    vi.advanceTimersByTime(8)
    heard({ tab, source, dx: 12, dy: 0, at, happened: performance.now(), scrolls: NONE })
  }
  flushSync()
  expect(swiping.tab).toBe('t')
  expect(swiping.stage).toBe('tracking')
}
function out(): boolean {
  flushSync()
  return swiping.tab !== null
}
function loseTimers(waited: number) {
  const lost = performance.now()
  vi.clearAllTimers()
  vi.advanceTimersByTime(lost + waited)
}
function playsOut() {
  vi.advanceTimersByTime(PLAYS + 1)
  expect(out()).toBe(false)
}
describe('a swipe always ends, and its arrow goes', () => {
  test('and the glide of the fingers, heard late on a busy page, starts no second one', () => {
    for (let strip = 0; strip < 4; strip++) swipe('touchpad')
    vi.advanceTimersByTime(QUIET)
    expect(swiping.stage).toBe('went')
    const happened = performance.now()
    playsOut()
    vi.advanceTimersByTime(SETTLE)
    heard({ tab, source: 'touchpad', dx: 12, dy: 0, at: at + 8, happened, scrolls: NONE })
    expect(out()).toBe(false)
  })
  test('when a third finger comes down', () => {
    touchpad(2)
    swipe('touchpad')
    touchpad(3)
    playsOut()
  })
  test('when the window loses focus', () => {
    swipe()
    window.dispatchEvent(new Event('blur'))
    playsOut()
  })
  test('when the page is hidden', () => {
    swipe()
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    visibility.mockRestore()
    playsOut()
  })
  test('when the pane switches to another tab mid-swipe, at once', () => {
    swipe()
    showing.set('p', { id: 'terminal' })
    expect(out()).toBe(false)
  })
  test('when its timer is lost, at the next stir of the pointer', () => {
    swipe()
    loseTimers(HOLD)
    expect(out()).toBe(true)
    window.dispatchEvent(new Event('pointermove'))
    playsOut()
  })
  test('and an arrow left out after its swipe ended goes at the next key', () => {
    swipe()
    window.dispatchEvent(new Event('touchend'))
    loseTimers(PLAYS)
    expect(out()).toBe(true)
    window.dispatchEvent(new Event('keydown'))
    expect(out()).toBe(false)
  })
})
