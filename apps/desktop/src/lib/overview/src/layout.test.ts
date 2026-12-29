import { expect, test } from 'vitest'
import { even, type Frame, joined, pane } from '../../panes/src/api'
import { around, type Box, fitOf, gridFor, lay, pageFor, paneSizes, seamPath, seamsAmong, windowOf } from './layout'

const room: Box = { x: 0, y: 0, w: 1200, h: 800 }
const panes = (tabs: Record<string, string[]>) => ({
  tabsOf: (id: string) => tabs[id] ?? [],
  sizeOf: () => null,
})
const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
test('one pane’s tabs are a grid of windows the pane’s shape, none over another', () => {
  const slots = lay(pane('p'), room, panes({ p: ['a', 'b', 'c', 'd', 'e'] }))
  expect(slots.map((one) => one.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
  expect(seamsAmong(pane('p'), slots)).toEqual([])
  for (const one of slots) {
    expect(one.w / one.h).toBeCloseTo(16 / 10)
    expect(one.x).toBeGreaterThanOrEqual(0)
    expect(one.x + one.w).toBeLessThanOrEqual(1200)
    for (const other of slots) if (other !== one) expect(overlaps(one, other)).toBe(false)
  }
})
test('one tab alone is a window on the canvas, not the pane again', () => {
  const [only] = lay(pane('p'), room, panes({ p: ['a'] }))
  expect(only?.w).toBeLessThan(room.w / 2)
  expect((only?.x ?? 0) + (only?.w ?? 0) / 2).toBeCloseTo(600)
})
test('panes side by side are groups side by side with a seam down each gap', () => {
  const frame = joined('s', 'row', even([pane('left'), pane('middle'), pane('right')]))
  const slots = lay(frame, room, panes({ left: ['a', 'b'], middle: ['c'], right: ['d'] }))
  const [left, middle, right] = ['left', 'middle', 'right'].map((id) =>
    around(slots.filter((one) => one.paneId === id)),
  )
  const [first, second, ...more] = seamsAmong(frame, slots)
  if (!left || !middle || !right || !first || !second) throw new Error('not laid out')
  expect(more).toEqual([])
  expect(first.along).toBe('row')
  expect(first.id).not.toBe(second.id)
  expect(left.x + left.w).toBeLessThan(first.from.x)
  expect(middle.x).toBeGreaterThan(first.from.x)
  expect(middle.x + middle.w).toBeLessThan(second.from.x)
  expect(right.x).toBeGreaterThan(second.from.x)
  expect(first.from.x).toBe(first.to.x)
  expect(seamPath(first)).toMatch(/^M[\d.]+ [\d.]+ C/)
})
test('one above the other is two groups stacked, the seam across', () => {
  const frame = split(0.5, 'column')
  const slots = lay(frame, room, panes({ l: ['a'], r: ['b'] }))
  const [top, bottom] = slots
  const [seam] = seamsAmong(frame, slots)
  expect(seam?.along).toBe('column')
  expect((top?.y ?? 0) + (top?.h ?? 0)).toBeLessThan(seam?.from.y ?? 0)
  expect(bottom?.y).toBeGreaterThan(seam?.from.y ?? 0)
})
test('the grid chosen gives each window the most room', () => {
  expect(gridFor(4, 16 / 10, { w: 1000, h: 700 }, 1000).across).toBe(2)
  expect(gridFor(3, 16 / 10, { w: 2000, h: 300 }, 2000).across).toBe(3)
})
test('on a narrow screen two windows lie side by side, wider than tall, and use its whole width', () => {
  for (const screen of [320, 360, 390, 430]) {
    const tall = { x: 0, y: 0, w: screen * 0.9, h: 740 }
    const size = windowOf({ w: screen, h: 800 }, screen)
    const [a, b] = lay(pane('p'), tall, { tabsOf: () => ['a', 'b'], sizeOf: () => size })
    if (!a || !b) throw new Error('not laid out')
    expect(b.y).toBe(a.y)
    expect(a.w).toBeGreaterThan(a.h)
    expect(b.x + b.w - a.x).toBeGreaterThan(tall.w * 0.95)
  }
  expect(windowOf({ w: 400, h: 860 }, 1280)).toEqual({ w: 400, h: 860 })
})
test('with many tabs the page gets longer and no window is laid smaller, until they fit the screen', () => {
  const ids = (count: number) => Array.from({ length: count }, (_, i) => `${i}`)
  const page = (count: number, screen: { w: number; h: number }) => {
    const size = windowOf({ w: screen.w, h: screen.h }, screen.w)
    return pageFor([pane('p')], screen, { tabsOf: () => ids(count), sizeOf: () => size })
  }
  const phone = { w: 350, h: 760 }
  expect(page(2, phone).h).toBe(phone.h)
  for (const count of [14, 40, 250]) expect(page(count, phone).window).toBeGreaterThanOrEqual(120)
  expect(page(250, phone).h).toBeGreaterThan(phone.h)
  expect(page(14, { w: 1168, h: 670 }).h).toBe(670)
})
test('windows moved anywhere still have a seam between a split’s sides, where there is a gap', () => {
  const frame = split(0.5)
  const slot = (id: string, paneId: string, x: number, y: number) => ({
    id,
    paneId,
    x,
    y,
    w: 100,
    h: 60,
  })
  const apart = seamsAmong(frame, [slot('a', 'l', 0, 0), slot('b', 'r', 300, 200)])
  expect(apart).toMatchObject([{ along: 'row', from: { x: 200, y: 0 }, to: { x: 200, y: 260 } }])
  expect(seamsAmong(frame, [slot('a', 'l', 0, 0), slot('b', 'r', 50, 100)])).toEqual([])
})
const split = (share: number, along: 'row' | 'column' = 'row'): Frame =>
  joined('s', along, [
    { share, frame: pane('l') },
    { share: 1 - share, frame: pane('r') },
  ])
const real = (frame: Frame, tabs: Record<string, string[]>, whole = { w: 1600, h: 900 }) => {
  const sizes = paneSizes(frame, whole)
  return { tabsOf: (id: string) => tabs[id] ?? [], sizeOf: (id: string) => sizes.get(id) ?? null }
}
test('a pane never shown takes its size from the splits it sits in', () => {
  const sizes = paneSizes(split(0.25), { w: 1600, h: 900 })
  expect(sizes.get('l')).toEqual({ w: 400, h: 900 })
  expect(sizes.get('r')).toEqual({ w: 1200, h: 900 })
  expect(paneSizes(split(0.5, 'column'), { w: 1600, h: 900 }).get('r')).toEqual({ w: 1600, h: 450 })
})
test('two panes the same size give windows the same size, however many tabs each holds', () => {
  const tabs = { l: ['a', 'b', 'c', 'd', 'e', 'f'], r: ['terminal'] }
  const slots = lay(split(0.5), room, real(split(0.5), tabs))
  const terminal = slots.find((one) => one.id === 'terminal')
  for (const one of slots) {
    expect(one.w).toBeCloseTo(terminal?.w ?? 0)
    expect(one.h).toBeCloseTo(terminal?.h ?? 0)
    expect(one.w / one.h).toBeCloseTo(800 / 900)
  }
})
test('a pane twice as wide gives windows twice as wide, each the shape of its pane', () => {
  const frame = split(1 / 3)
  const [a, , , d] = lay(frame, room, real(frame, { l: ['a', 'b', 'c'], r: ['d'] }))
  expect((d?.w ?? 0) / (a?.w ?? 1)).toBeCloseTo(2)
  expect((a?.w ?? 0) / (a?.h ?? 1)).toBeCloseTo(533.33 / 900, 2)
  expect((d?.w ?? 0) / (d?.h ?? 1)).toBeCloseTo(1066.67 / 900, 2)
})
test('one scale for several spaces keeps their windows in proportion too', () => {
  const busy = real(pane('l'), { l: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] })
  const calm = real(pane('r'), { r: ['x'] })
  const [alone] = lay(pane('r'), room, calm)
  const scale = Math.min(fitOf(pane('l'), room, busy), fitOf(pane('r'), room, calm))
  const [many] = lay(pane('l'), room, busy, scale)
  const [few] = lay(pane('r'), room, calm, scale)
  expect(few?.w).toBeCloseTo(many?.w ?? 0)
  expect(few?.w).toBeLessThan(alone?.w ?? 0)
})
