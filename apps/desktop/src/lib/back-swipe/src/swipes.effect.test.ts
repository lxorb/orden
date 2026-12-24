import { providePort, webPages } from '@orden/contracts'
import { describe, expect, test, vi } from 'vitest'

const front = vi.hoisted(() => ({ id: 't', kind: 'note', paneId: 'p', canGoBack: true, canGoForward: false }))
vi.mock('../../platform/src/tauri', () => ({ isDesktop: false, isMobile: false }))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    tabs: [],
    showing: () => front,
    goBack: () => undefined,
    goForward: () => undefined,
  },
}))
const { heard, listen } = await import('./swipes')
const { swiping } = await import('./shown.svelte')
const PAGE = {
  url: null,
  title: '',
  kept: null,
  back: true,
  forward: false,
  zoom: 1,
  shot: null,
  loading: false,
  icon: null,
  live: false,
  shown: false,
  playing: false,
  muted: false,
}
providePort('web.pages', { ...webPages(), of: () => PAGE })
type Tab = import('../../workspace/src/api').Tab
const pane = document.createElement('div')
pane.dataset.pane = 'p'
document.body.append(pane)
let measured = 0
pane.getBoundingClientRect = () => {
  measured++
  return DOMRect.fromRect({ x: 0, y: 40, width: 800, height: 560 })
}
const NONE = { left: false, right: false }
const tabOf = (id: string) => ({ id, kind: 'note', paneId: 'p', canGoBack: true, canGoForward: false }) as Tab
let tab = tabOf('t')
const step = (dx: number, at: number) => heard({ tab, source: 'touch', dx, dy: 0, at, happened: at, scrolls: NONE })
const fresh = (id: string) => {
  front.id = id
  tab = tabOf(id)
  measured = 0
}
describe('the arrow', () => {
  test('is out at the first step, where the fingers are, in the same turn', () => {
    fresh('out')
    step(-2, 1)
    expect(swiping.tab).toBe('out')
    expect(swiping.travel).toBe(2)
    for (let at = 2; at < 40; at++) {
      step(-3, at * 8)
      expect(swiping.travel).toBe(2 + 3 * (at - 1))
    }
  })
  test('measures the room it comes in over once, not at every step', () => {
    fresh('room')
    for (let at = 1; at < 40; at++) step(-3, at * 8)
    expect(swiping.tab).toBe('room')
    expect(measured).toBe(1)
  })
  test('comes for a finger from the edge that carries the view, not for one that draws', () => {
    const stop = listen()
    const paper = pane.appendChild(document.createElement('div'))
    const touch = (type: string, clientX: number) =>
      paper.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientX, clientY: 300 }] }))
    const across = (gesture: string) => {
      paper.dataset.gesture = gesture
      swiping.tab = null
      touch('touchstart', 4)
      for (let x = 8; x < 200; x += 4) touch('touchmove', x)
      const came = swiping.tab
      touch('touchcancel', 200)
      return came
    }
    fresh('edge')
    expect(['pan', 'draw', 'lasso'].map(across)).toEqual(['edge', null, null])
    stop()
  })
})
