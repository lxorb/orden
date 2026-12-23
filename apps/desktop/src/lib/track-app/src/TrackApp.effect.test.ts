import { flushSync, mount, unmount, type Component } from 'svelte'
import { afterEach, expect, test } from 'vitest'
import { account } from '../../accounts/src/api'
import { loadTrackApp, TrackNav, type TrackParts, WIDE } from './api'

const { default: TrackApp } = await loadTrackApp()
const blank = (() => ({})) as unknown as Component<never>
const screens = {
  Now: blank,
  Day: blank,
  DayPick: blank,
  Stats: blank,
  Spent: blank,
  Activities: blank,
  Activity: blank,
  Asks: blank,
  reminders: { on: false, set: () => undefined },
  ticking: () => ({ now: Date.now() }),
  titleOf: () => 'Today',
  refreshed: () => Promise.resolve(),
  watchTrack: () => () => undefined,
} as unknown as TrackParts
let close: () => void = () => undefined
afterEach(() => {
  close()
  document.body.replaceChildren()
})
function shown(width: number, screen: 'now' | 'day') {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: width })
  account.token = 'session'
  account.user = { id: 'me', email: 'me@example.com', name: null }
  const nav = new TrackNav()
  nav.show(screen)
  const made = mount(TrackApp, { target: document.body, props: { screens, nav } })
  close = () => void unmount(made)
  flushSync()
}
test.each([
  ['beside the other screens', WIDE + 200, 'now'],
  ['on its own', WIDE - 200, 'day'],
] as const)('Day’s header is never inside the pane that scrolls, %s', (_, width, screen) => {
  shown(width, screen)
  const pane = document.querySelector('[data-track-pane=day]')
  const head = document.querySelector('[data-track-timeline-open]')
  expect(pane && head).toBeTruthy()
  expect(pane?.contains(head)).toBe(false)
  expect(pane?.previousElementSibling?.contains(head)).toBe(true)
})
