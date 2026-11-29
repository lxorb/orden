import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { aimsAt, Submenu, SUBMENU_AIM, SUBMENU_DELAY } from './menu.svelte'

const RIGHT = { left: 200, right: 360, top: 40, bottom: 240 }
const LEFT = { left: 0, right: 100, top: 40, bottom: 240 }
describe('a pointer aims at an open submenu', () => {
  test('when it moves toward the submenu inside the cone from where it was to the near edge', () => {
    expect(aimsAt({ x: 150, y: 50 }, { x: 160, y: 60 }, RIGHT)).toBe(true)
    expect(aimsAt({ x: 150, y: 50 }, { x: 160, y: 48 }, RIGHT)).toBe(true)
    expect(aimsAt({ x: 150, y: 200 }, { x: 170, y: 215 }, RIGHT)).toBe(true)
  })
  test('and on a submenu that opened to the left as well', () => {
    expect(aimsAt({ x: 150, y: 50 }, { x: 140, y: 60 }, LEFT)).toBe(true)
    expect(aimsAt({ x: 150, y: 50 }, { x: 160, y: 60 }, LEFT)).toBe(false)
  })
  test('not when it stands still, goes away, or slides steeply down the menu', () => {
    expect(aimsAt({ x: 150, y: 50 }, { x: 150, y: 50 }, RIGHT)).toBe(false)
    expect(aimsAt({ x: 150, y: 50 }, { x: 140, y: 60 }, RIGHT)).toBe(false)
    expect(aimsAt({ x: 150, y: 50 }, { x: 152, y: 260 }, RIGHT)).toBe(false)
    expect(aimsAt({ x: 150, y: 260 }, { x: 155, y: 300 }, RIGHT)).toBe(false)
  })
  test('and always once it is over the submenu', () => {
    expect(aimsAt({ x: 150, y: 50 }, { x: 250, y: 200 }, RIGHT)).toBe(true)
  })
})
describe('a submenu that follows the pointer', () => {
  let changes: (string | null)[] = []
  let box: typeof RIGHT | null = null
  const made = () =>
    new Submenu<string>(
      (key) => changes.push(key),
      () => box,
    )
  beforeEach(() => {
    vi.useFakeTimers()
    changes = []
    box = null
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  test('opens after a short rest on its row, not at once', () => {
    const sub = made()
    sub.hover('new', { x: 100, y: 50 })
    expect(sub.open).toBe(null)
    vi.advanceTimersByTime(SUBMENU_DELAY - 1)
    expect(changes).toEqual([])
    vi.advanceTimersByTime(1)
    expect(sub.open).toBe('new')
    expect(changes).toEqual(['new'])
  })
  test('a pointer only passing over the row opens nothing', () => {
    const sub = made()
    sub.hover('new', { x: 100, y: 50 })
    vi.advanceTimersByTime(SUBMENU_DELAY / 2)
    sub.hover(null, { x: 100, y: 80 })
    vi.advanceTimersByTime(SUBMENU_DELAY / 2)
    sub.hover(null, { x: 100, y: 82 })
    vi.advanceTimersByTime(SUBMENU_DELAY * 2)
    expect(changes).toEqual([])
  })
  test('more moves on the same row do not push its opening back', () => {
    const sub = made()
    for (let at = 0; at < 10; at++) {
      sub.hover('new', { x: 100 + at, y: 50 })
      vi.advanceTimersByTime(SUBMENU_DELAY / 5)
    }
    expect(changes).toEqual(['new'])
  })
  test('stays open while the pointer crosses other rows on its way into it', () => {
    const sub = made()
    sub.now('new')
    box = RIGHT
    sub.hover('new', { x: 150, y: 50 })
    sub.hover(null, { x: 160, y: 60 })
    vi.advanceTimersByTime(SUBMENU_AIM / 2)
    sub.hover('other', { x: 175, y: 70 })
    vi.advanceTimersByTime(SUBMENU_AIM / 2)
    sub.stay()
    vi.advanceTimersByTime(SUBMENU_AIM * 2)
    expect(sub.open).toBe('new')
    expect(changes).toEqual(['new'])
  })
  test('and gives way to the row the pointer stops on', () => {
    const sub = made()
    sub.now('new')
    box = RIGHT
    sub.hover('new', { x: 150, y: 50 })
    sub.hover('other', { x: 160, y: 60 })
    vi.advanceTimersByTime(SUBMENU_AIM)
    expect(sub.open).toBe('other')
    expect(changes).toEqual(['new', 'other'])
  })
  test('closes soon when the pointer moves down to a plain row', () => {
    const sub = made()
    sub.now('new')
    box = RIGHT
    sub.hover('new', { x: 150, y: 50 })
    sub.hover(null, { x: 150, y: 80 })
    vi.advanceTimersByTime(SUBMENU_DELAY)
    expect(sub.open).toBe(null)
    expect(changes).toEqual(['new', null])
  })
  test('leaving the menu keeps what is open and drops what was about to open', () => {
    const sub = made()
    sub.now('new')
    box = RIGHT
    sub.hover('other', { x: 150, y: 80 })
    sub.leave()
    vi.advanceTimersByTime(SUBMENU_AIM * 2)
    expect(sub.open).toBe('new')
  })
  test('a reset forgets the open one without telling', () => {
    const sub = made()
    sub.now('new')
    sub.reset()
    expect(sub.open).toBe(null)
    expect(changes).toEqual(['new'])
  })
})
