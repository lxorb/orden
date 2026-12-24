import { afterEach, beforeEach, expect, test } from 'vitest'
import { follows } from './follows'

let told: string[]
let node: HTMLElement
let held: ReturnType<typeof follows>
beforeEach(() => {
  told = []
  node = document.body.appendChild(document.createElement('div'))
  held = follows(node, {
    takes: () => true,
    claims: (dx, dy) => (Math.abs(dy) > 10 ? false : dx > 10 || null),
    begin: () => ({
      move: (dx) => told.push(`to ${String(dx)}`),
      drop: ({ x }) => told.push(`dropped at ${String(x)}`),
      undone: () => told.push('undone'),
    }),
  })
})
afterEach(() => {
  held.destroy()
  node.remove()
})
function touch(type: string, at: number, ...points: [id: number, x: number, y?: number][]) {
  const touches = points.map(([identifier, clientX, clientY = 0]) => ({ identifier, clientX, clientY }))
  const event = Object.assign(new Event(type, { cancelable: true }), { touches })
  Object.defineProperty(event, 'timeStamp', { value: at })
  node.dispatchEvent(event)
  return event.defaultPrevented
}
test.each<[string, () => unknown, string]>([
  ['the release', () => touch('touchend', 20), 'dropped at 2'],
  ['the system taking the finger', () => touch('touchcancel', 20), 'undone'],
  ['a second finger', () => touch('touchstart', 20, [1, 40], [2, 90]), 'undone'],
  ['its element unmounted', () => held.destroy(), 'undone'],
])('%s ends a swipe, once', (_name, end, last) => {
  touch('touchstart', 0, [1, 0])
  expect(touch('touchmove', 5, [1, 6])).toBe(false)
  expect(touch('touchmove', 15, [1, 20])).toBe(true)
  touch('touchmove', 20, [1, 30])
  end()
  touch('touchmove', 30, [1, 60])
  touch('touchend', 40)
  expect(told).toEqual(['to 20', 'to 30', last])
})
test('a finger that scrolls is left alone until it is set down again', () => {
  touch('touchstart', 0, [1, 0])
  touch('touchmove', 5, [1, 0, 20])
  expect(touch('touchmove', 10, [1, 60, 20])).toBe(false)
  touch('touchend', 15)
  expect(told).toEqual([])
})
