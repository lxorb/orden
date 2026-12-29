import { describe, expect, test } from 'vitest'
import { INK_TOOLS, type InkPoint, type InkStroke } from '@orden/markdown/canvas'
import { drawnFrom, drawnOn, drawnTo, INK_STYLES, Outline, outlineOf, type Point } from './api'
import { written } from '../test/handwriting'

const stroke = (tool: InkStroke['tool'], points: InkPoint[]): InkStroke => ({
  id: 's',
  tool,
  color: 'ink',
  size: INK_STYLES[tool].size,
  points,
})
const point = (x: number, y: number): InkPoint => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: x + y })
const corners = Array.from({ length: 60 }, (_one, at) => point(at * 3, at % 6 < 3 ? 0 : 45))
const long = [1, 2, 3, 4, 5].flatMap((seed) => written(seed))
const drawn: Record<string, InkPoint[]> = {
  handwriting: written(7),
  'a fast hand': written(11, 24),
  corners,
  'a dot': [point(0, 0)],
  'a hand held still': Array.from({ length: 9 }, () => point(5, 5)),
  long,
}
const area = (ring: readonly Point[]) =>
  ring.reduce((sum, at, one) => {
    const next = ring[(one + 1) % ring.length] ?? at
    return sum + at.x * next.y - next.x * at.y
  }, 0)

describe('the outline of a stroke being written', () => {
  const cases = INK_TOOLS.flatMap((tool) => Object.keys(drawn).map((what) => [tool, what] as const))
  test.each(cases)('is the outline of the stroke once finished, at every sample: %s, %s', (tool, what) => {
    const [first, ...rest] = drawn[what] ?? []
    const live = new Outline(stroke(tool, []))
    let line = drawnFrom(stroke(tool, [first!]))
    live.follow(line.stroke.points)
    for (const [index, sample] of rest.entries()) {
      line = drawnOn(line, [sample])
      live.follow(line.stroke.points)
      if (index % 7 === 0 || index === rest.length - 1) expect(live.rings).toEqual(outlineOf(line.stroke))
    }
    if (rest.length) expect(outlineOf(drawnTo(line, null)).length).toBeGreaterThan(0)
  })
  test.each(INK_TOOLS)('leaves the settled part of a %s stroke alone', (tool) => {
    const live = new Outline(stroke(tool, []))
    live.follow(long.slice(0, -1))
    const settled = live.pieces.slice(0, -6)
    const whole = live.box
    const dirty = live.follow(long)
    expect(settled.length).toBeGreaterThan(4)
    settled.forEach((piece, index) => expect(live.pieces[index]).toBe(piece))
    expect(dirty!.width * dirty!.height).toBeLessThan(whole!.width * whole!.height)
  })
  test.each(INK_TOOLS)('begins as a dot of the width of the %s, however hard it is pressed', (tool) => {
    const [soft, hard] = [0.05, 1].map((pressure) => outlineOf(stroke(tool, [{ ...point(0, 0), pressure }])))
    expect(soft).toEqual(hard)
    const far = soft!.flat().map((one) => Math.hypot(one.x, one.y))
    expect(Math.max(...far)).toBeGreaterThanOrEqual(INK_STYLES[tool].size / 2)
  })
  test('marks all it covered and covers as changed', () => {
    const live = new Outline(stroke('brush', []))
    for (let to = 1; to <= 60; to++) {
      const was = live.pieces.at(-1)?.box
      const dirty = live.follow(drawn.handwriting!.slice(0, to))!
      for (const box of [was, live.pieces.at(-1)?.box]) {
        if (!box) continue
        expect(dirty.x).toBeLessThanOrEqual(box.x)
        expect(dirty.x + dirty.width).toBeGreaterThanOrEqual(box.x + box.width - 1e-9)
      }
    }
  })
  test('grows only with the stroke it began', () => {
    const live = new Outline(stroke('pen', []))
    live.follow(long.slice(0, 50))
    expect(live.grows(long.slice(0, 60))).toBe(true)
    expect(live.grows(written(9))).toBe(false)
    expect(live.grows([point(0, 0), point(9, 9)])).toBe(false)
  })
})
describe('the rings of an outline', () => {
  test.each(INK_TOOLS)('all turn the same way, so ink over ink of one %s stroke stays ink', (tool) => {
    for (const points of [drawn.handwriting!, corners, long]) {
      const ways = outlineOf(stroke(tool, points)).map((ring) => Math.sign(Math.round(area(ring) * 1e3)))
      expect(new Set(ways.filter((way) => way !== 0)).size).toBe(1)
    }
  })
  test.each(INK_TOOLS)('are finite and stay by the points of a %s stroke', (tool) => {
    const points = [...corners, corners.at(-1)!, corners.at(-1)!, corners.at(-3)!]
    for (const { x, y } of outlineOf(stroke(tool, points)).flat()) {
      expect(x).toBeGreaterThan(-30)
      expect(x).toBeLessThan(210)
      expect(y).toBeGreaterThan(-30)
      expect(y).toBeLessThan(75)
    }
  })
})
