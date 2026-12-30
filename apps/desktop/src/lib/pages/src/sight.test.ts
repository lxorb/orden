import { describe, expect, it } from 'vitest'
import { inSight, widened } from './sight'

const column = (count: number) => Array.from({ length: count }, (_unused, at) => ({ y: at * 1140, height: 1100 }))
describe('the pages in sight', () => {
  it('are the few around the camera, not all of a thousand', () => {
    const shown = inSight(column(1000), { x: 0, y: 550, scale: 1 }, 800)
    expect(shown.from).toBe(0)
    expect(shown.to).toBeLessThanOrEqual(3)
  })
  it('follow the camera to the last page', () => {
    const pages = column(1000)
    const last = pages[999]!
    const shown = inSight(pages, { x: 0, y: last.y + last.height / 2, scale: 1 }, 800)
    expect(shown.to).toBe(1000)
    expect(shown.to - shown.from).toBeLessThanOrEqual(3)
  })
  it('reach further out when the camera is zoomed out', () => {
    const near = inSight(column(1000), { x: 0, y: 50_000, scale: 1 }, 800)
    const far = inSight(column(1000), { x: 0, y: 50_000, scale: 0.1 }, 800)
    expect(far.to - far.from).toBeGreaterThan(near.to - near.from)
  })
  it('hold the pages a screen beyond the edge, so they are drawn before they are reached', () => {
    expect(inSight(column(1000), { x: 0, y: 550, scale: 1 }, 800)).toEqual({ from: 0, to: 2 })
  })
  it('are none when the camera is far from every page', () => {
    expect(inSight(column(3), { x: 0, y: -100_000, scale: 1 }, 800)).toEqual({ from: 0, to: 0 })
  })
})
describe('the pages kept as a rough picture for a fast scroll', () => {
  const settled = (rough: { from: number; to: number }, sight: { from: number; to: number }) => {
    let now = rough
    for (let frame = 0; frame < 40; frame++) now = widened(now, sight, 100)
    return now
  }
  it('grow by a page on each side at a time, to a few beyond those in sight, and start anew after a jump', () => {
    expect(widened({ from: 0, to: 0 }, { from: 0, to: 3 }, 100)).toEqual({ from: 0, to: 3 })
    expect(widened({ from: 38, to: 44 }, { from: 40, to: 43 }, 100)).toEqual({ from: 37, to: 45 })
    expect(settled({ from: 0, to: 0 }, { from: 40, to: 43 })).toEqual({ from: 32, to: 51 })
    expect(widened({ from: 32, to: 51 }, { from: 80, to: 83 }, 100)).toEqual({ from: 79, to: 84 })
    expect(settled({ from: 32, to: 51 }, { from: 97, to: 100 })).toEqual({ from: 89, to: 100 })
  })
  it('are only those in sight while the notebook is hidden', () => {
    const kept = widened({ from: 32, to: 51 }, { from: 40, to: 43 }, 100, 0)
    expect(kept).toEqual({ from: 40, to: 43 })
    expect(widened(kept, { from: 40, to: 43 }, 100, 0)).toBe(kept)
  })
})
