import { expect, test } from 'vitest'
import { roomFor, settled, stripLanding, stripPlace } from './free'
import { cellAt } from './cells'
import { around, type Box, type Slot } from './layout'

const at = (id: string, x: number, y: number, paneId = 'p'): Slot => ({
  id,
  paneId,
  x,
  y,
  w: 200,
  h: 120,
})
const overlaps = (a: Box, b: Box) =>
  a.x + a.w + 27 < b.x || b.x + b.w + 27 < a.x || a.y + a.h + 59 < b.y || b.y + b.h + 59 < a.y ? false : true
const clear = (all: readonly Slot[]) => all.every((a, i) => all.every((b, j) => i === j || !overlaps(a, b)))
test('a window let go on others keeps its place, and they are pushed out of its way', () => {
  const windows = [at('a', 0, 0), at('b', 240, 0), at('c', 480, 0), at('held', 220, 20)]
  const after = settled(windows, new Set(['held']), true)
  expect(after.find((one) => one.id === 'held')).toEqual(windows[3])
  expect(clear(after)).toBe(true)
  expect(after.find((one) => one.id === 'b')).not.toEqual(windows[1])
})
test('windows clear of each other are not moved at all', () => {
  const windows = [at('a', 0, 0), at('b', 400, 0), at('c', 0, 400)]
  expect(settled(windows, new Set())).toEqual(windows)
})
test('let go among a pane’s windows, it lands in its strip where it reads among them', () => {
  const slots = [at('a', 0, 0), at('b', 300, 0), at('c', 0, 300), at('q', 900, 0, 'other')]
  expect(stripLanding(slots, 'x', { x: 130, y: 10, w: 200, h: 120 })).toEqual({
    paneId: 'p',
    before: 'b',
  })
  expect(stripLanding(slots, 'x', { x: -260, y: 310, w: 200, h: 120 })).toEqual({
    paneId: 'p',
    before: 'c',
  })
  expect(stripLanding(slots, 'x', { x: 1150, y: 0, w: 200, h: 120 })).toEqual({
    paneId: 'other',
    before: null,
  })
  expect(stripLanding([], 'x', { x: 0, y: 0, w: 1, h: 1 })).toBe(null)
})
test('a held window pushes only the windows of the cell it is in, so a cell of one window it comes to is still there to point into', () => {
  const windows = [at('a1', 0, 0), at('a2', 240, 0), at('b1', 900, 0), at('held', 0, 0)]
  const cell = (id: string) => (id.startsWith('b') ? 'b' : 'a')
  const over = { x: 880, y: 10, w: 200, h: 120 }
  const inA = roomFor(windows, new Map([['held', over]]), (id) => cell(id) === 'a')
  expect(inA.find((one) => one.id === 'b1')).toEqual(windows[2])
  const box = (key: string) => around(inA.filter((one) => one.id !== 'held' && cell(one.id) === key)) ?? over
  const cells = ['a', 'b'].map((key) => ({ key, box: box(key) }))
  expect(cellAt(cells, 'a', 980, 60)).toBe('b')
  const inB = roomFor(windows, new Map([['held', over]]), (id) => cell(id) === 'b')
  expect(inB.find((one) => one.id === 'b1')).not.toEqual(windows[2])
  expect(inB.filter((one) => cell(one.id) === 'a' && one.id !== 'held')).toEqual(windows.slice(0, 2))
  expect(clear(inB.filter((one) => one.id !== 'a1' && one.id !== 'a2'))).toBe(true)
})
test('several windows held at once each stay under the hand, and the cell makes room for all', () => {
  const windows = [at('a1', 0, 0), at('a2', 228, 0), at('a3', 456, 0), at('x', 0, 300)]
  const held = new Map([
    ['x', { x: 200, y: 10, w: 200, h: 120 }],
    ['a3', { x: 428, y: 10, w: 200, h: 120 }],
  ])
  const out = roomFor(windows, held, () => true)
  expect(out.find((one) => one.id === 'x')).toMatchObject(held.get('x') ?? {})
  expect(out.find((one) => one.id === 'a3')).toMatchObject(held.get('a3') ?? {})
  expect(clear(out)).toBe(true)
})
test('new windows opened among windows kept where they were let go never lie on any of them', () => {
  const kept: Slot[] = []
  for (let row = 0; row < 3; row++)
    for (let column = 0; column < 4; column++) kept.push(at(`k${row}${column}`, column * 228, row * 180))
  const still = new Set(kept.map((one) => one.id))
  const fresh = [at('n0', 120, 90), at('n1', 330, 100), at('n2', 560, 250), at('n3', 100, 20)]
  const after = settled([...kept, ...fresh], still)
  expect(clear(after)).toBe(true)
  for (const one of kept) expect(after.find((other) => other.id === one.id)).toEqual(one)
})
test('whatever is kept and whatever is new, nothing lies on anything after', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let run = 0; run < 60; run++) {
    const windows = Array.from({ length: 4 + Math.floor(random() * 20) }, (_, i) => ({
      ...at(`w${i}`, random() * 900, random() * 600),
      w: 80 + random() * 200,
      h: 60 + random() * 160,
    }))
    const still = new Set(windows.filter(() => random() < 0.6).map((one) => one.id))
    for (const together of [false, true]) {
      const held = together ? new Set(['w0']) : still
      const after = settled(windows, held, together)
      expect(clear(after)).toBe(true)
      if (together) expect(after[0]).toEqual(windows[0])
    }
  }
})
test('a window let go before another lands at that one’s place among the strip’s tabs', () => {
  expect(stripPlace(['a', 'b', 'c'], 'c', 'b')).toBe(1)
  expect(stripPlace(['a', 'b', 'c'], 'a', null)).toBe(2)
  expect(stripPlace(['a', 'b'], 'x', 'b')).toBe(1)
  expect(stripPlace(['a', 'b'], 'x', 'essential')).toBe(2)
})
test('a window let go where it already is moves nowhere', () => {
  expect(stripPlace(['a', 'b', 'c'], 'b', 'c')).toBeNull()
  expect(stripPlace(['a', 'b', 'c'], 'c', null)).toBeNull()
})
