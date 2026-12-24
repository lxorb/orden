import { expect, test } from 'vitest'
import { type Corners, Flight, paneDrawn } from './flight'

const box = { x: 300, y: 38, width: 800, height: 640 }
const head = 40
const CORNERS: Corners = [10, 10, 0, 0]
const still = { x: 0, y: 0, zoom: 1 }
const numbers = (said: string) => (said.match(/-?[\d.]+/g) ?? []).map(Number)
test('at home a pane is drawn exactly where it is laid out, its strip and its own corners and all', () => {
  const pose = { x: 300, y: 78, w: 800, h: 600, tab: 0, alpha: 1 }
  expect(paneDrawn(pose, still, { box, head, corners: CORNERS }, 10, 0)).toEqual({
    transform: 'translate(0px, 0px) scale(1)',
    clipPath: 'inset(0px 0 0px 0 round 10px 10px 0px 0px)',
    opacity: '1',
  })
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
  expect((box.height - head - bottom) * scale).toBeCloseTo(120)
  for (const one of corners) expect(one * scale).toBeCloseTo(10)
})
test('a window rests once it is within half a pixel on the screen, however far the canvas is zoomed out', () => {
  const pose = { x: 100, y: 100, w: 320, h: 240, tab: 0, alpha: 1 }
  const restsAt = (zoom: number) => {
    const one = new Flight(pose)
    one.aim({ ...pose, x: 101 }, zoom)
    return one.step(0)
  }
  expect(restsAt(0.25)).toBe(true)
  expect(restsAt(1)).toBe(false)
})
