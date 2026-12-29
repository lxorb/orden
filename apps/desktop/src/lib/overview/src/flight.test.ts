import { expect, test } from 'vitest'
import { type Corners, Flight, paneDrawn } from './flight'

const box = { x: 300, y: 38, width: 800, height: 640 }
const head = 40
const CORNERS: Corners = [10, 10, 0, 0]
const still = { x: 0, y: 0, zoom: 1 }
const numbers = (said: string) => (said.match(/-?[\d.]+/g) ?? []).map(Number)
test('at home a pane is drawn exactly where it is laid out, and nothing of it or of its shadow is cut away', () => {
  const pose = { x: 300, y: 78, w: 800, h: 600, tab: 0, alpha: 1 }
  const { transform, clipPath, opacity } = paneDrawn(pose, still, { box, head, corners: CORNERS }, 10, 0)
  expect([transform, opacity]).toEqual(['translate(0px, 0px) scale(1)', '1'])
  expect(Math.max(...numbers(clipPath.split('round')[0] ?? ''))).toBeLessThan(-8)
})
test('out on the canvas, what the pane shows lies on its window under the camera, its strip cut away', () => {
  const camera = { x: 40, y: -20, zoom: 0.5 }
  const pose = { x: 200, y: 300, w: 320, h: 240, tab: 0, alpha: 1 }
  const drawn = paneDrawn(pose, camera, { box, head, corners: CORNERS }, 10, 1)
  const [tx = 0, ty = 0, scale = 1] = numbers(drawn.transform)
  expect([box.x + tx, box.y + ty + scale * head]).toEqual([140, 130])
  expect(scale * box.width).toBeCloseTo(160)
  const [top, , bottom = 0, , ...corners] = numbers(drawn.clipPath)
  expect(top).toBe(head)
  expect(drawn.clipPath).toMatch(/^inset\((-?[\d.]+px ){3}round( [\d.]+px){4}\)$/)
  expect((box.height - head - bottom) * scale).toBeCloseTo(120)
  for (const one of corners) expect(one * scale).toBeCloseTo(10)
  const [under = 0] = numbers(paneDrawn(pose, camera, { box, head, corners: CORNERS }, 10, 1, 30).clipPath)
  expect((under - head) * scale).toBeCloseTo(30)
})
test('a window rests only where no eye sees it move the rest of the way, however far the canvas is zoomed out', () => {
  const pose = { x: 100, y: 100, w: 320, h: 240, tab: 0, alpha: 1 }
  const restsAt = (zoom: number) => {
    const one = new Flight(pose)
    one.aim({ ...pose, x: 100.3 }, zoom)
    return one.step(0)
  }
  expect(restsAt(0.25)).toBe(true)
  expect(restsAt(1)).toBe(false)
})
