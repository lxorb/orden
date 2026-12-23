import { describe, expect, test } from 'vitest'
import { GRID } from '../../plane/src/api'
import { aimed, fading, type Fade, latticeLayers, latticeLevel, settled, stepped } from './lattice'

const MS = 200
function zooms(): number[] {
  const out: number[] = []
  for (let scale = 8; scale > 0.0002; scale /= 1.03) out.push(scale)
  return out
}
function through(fade: Fade, wound: number, frame = 16): Fade {
  let out = fade
  for (let gone = 0; gone < wound; gone += frame) out = stepped(out, frame, MS)
  return out
}
describe('the level a zoom asks for', () => {
  test('keeps the points on screen in a comfortable band, and only coarsens as the plane goes out', () => {
    let level = latticeLevel(8)
    expect(level).toBe(0)
    for (const scale of zooms()) {
      const next = latticeLevel(scale, level)
      expect(next, String(scale)).toBeGreaterThanOrEqual(level)
      level = next
      const step = latticeLayers(level, scale)[0]!.step
      expect(step, String(scale)).toBeGreaterThanOrEqual(12)
      if (level > 0) expect(step, String(scale)).toBeLessThan(30)
    }
  })
  test('does not flap for a zoom hovering on a threshold', () => {
    let level = 0
    for (const scale of [0.6, 0.599, 0.601, 0.6, 0.62, 0.599, 0.7, 0.61]) level = latticeLevel(scale, level)
    expect(level).toBe(1)
    for (const scale of [0.8, 0.76, 0.9, 0.75, 0.8]) level = latticeLevel(scale, level)
    expect(level).toBe(0)
  })
  test('takes a level that is not one, and a zoom that is not a zoom, in its stride', () => {
    for (const held of [-5, Number.NaN, 2.4]) expect(latticeLevel(1, held)).toBe(0)
    for (const scale of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) expect(latticeLevel(scale, 3)).toBe(3)
    expect(latticeLayers(1, 0)).toEqual([])
    expect(latticeLayers(Number.NaN, 1)).toEqual([])
  })
})
describe('the fade between levels', () => {
  test('arrives, and stands still until something asks it to move', () => {
    const still = settled(2)
    expect(stepped(still, 16, MS)).toBe(still)
    const going = aimed(still, 3)
    expect(fading(going)).toBe(true)
    const half = through(going, MS / 2)
    expect(half.at).toBeGreaterThan(2)
    expect(half.at).toBeLessThan(3)
    expect(through(going, MS)).toMatchObject({ at: 3 })
    expect(fading(through(going, MS))).toBe(false)
  })
  test('turns round from where it is rather than queueing behind itself', () => {
    const out = through(aimed(settled(2), 3), MS / 2)
    const back = aimed(out, 2)
    expect(back.at).toBe(out.at)
    expect(through(back, MS).at).toBe(2)
    expect(aimed(back, 2)).toBe(back)
  })
  test('draws the coarser level whole and the finer one fading over it, one tile once settled', () => {
    expect(latticeLayers(2, 0.25)).toEqual([{ every: 4 * GRID, step: GRID, showing: 1 }])
    const [coarse, fine] = latticeLayers(1.4, 0.5)
    expect(coarse).toMatchObject({ every: 4 * GRID, showing: 1 })
    expect(fine?.every).toBe(2 * GRID)
    expect(fine?.showing).toBeCloseTo(0.6, 12)
    expect(latticeLayers(2.999, 1)).toHaveLength(1)
  })
})
