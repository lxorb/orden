import { describe, expect, test } from 'vitest'
import type { InkStroke } from '@orden/markdown/canvas'
import { BoxIndex, strokeBox } from '../../plane/src/api'
import { Rubbing } from './rub'

const line = (id: string, y: number): InkStroke => ({
  id,
  tool: 'pen',
  color: 'ink',
  size: 2,
  points: [0, 100].map((x) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
})
describe('rubbing out along a way', () => {
  const ink = [line('a', 0), line('b', 50)]
  const way = [10, 40, 70].map((x) => ({ x, y: 0 }))
  const rubbed = (whole: boolean, reach: number, ...ways: (typeof way)[]) => {
    const rubs = new Rubbing(new BoxIndex(strokeBox))
    for (const ats of ways) rubs.rub(ink, ats, reach, whole)
    return rubs
  }
  test('cuts at every point of the way at once, as one cut after another would', () => {
    const once = rubbed(false, 5, way).over(ink)
    const oneByOne = rubbed(false, 5, ...way.map((at) => [at])).over(ink)
    expect(once.map((stroke) => stroke.points)).toEqual(oneByOne.map((stroke) => stroke.points))
    expect(once).toHaveLength(5)
    expect(once.at(-1)).toBe(ink[1])
  })
  test('takes whole strokes as far off as it reaches, and leaves one further off', () => {
    expect(rubbed(true, 5, way).over(ink)).toEqual([ink[1]])
    expect(rubbed(true, 49, way).over(ink)).toEqual([])
  })
  test('touches nothing where nothing is', () => {
    const rubs = rubbed(false, 5, [{ x: 500, y: 500 }])
    expect([rubs.touched, rubs.over(ink)]).toEqual([false, ink])
  })
})
