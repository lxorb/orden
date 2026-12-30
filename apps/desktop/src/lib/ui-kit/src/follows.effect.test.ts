import { afterEach, beforeEach, expect, test } from 'vitest'
import { follows } from './api'

let told: string[]
let node: HTMLElement
let row: HTMLElement
let held: ReturnType<typeof follows>
beforeEach(() => {
  told = []
  node = document.body.appendChild(document.createElement('div'))
  row = node.appendChild(document.createElement('p'))
  held = follows(node, {
    takes: () => (across, down) => {
      if (Math.abs(down) > 10) return 'leaves'
      if (across <= 10) return 'waits'
      return {
        move: (dx) => told.push(`to ${String(dx)}`),
        drop: ({ x }) => told.push(`dropped at ${String(x)}`),
        undone: () => told.push('undone'),
      }
    },
    over: () => told.push('over'),
  })
})
afterEach(() => {
  held.destroy()
  node.remove()
})
function touch(type: string, at: number, ...points: [id: number, x: number, y?: number][]) {
  const touches = points.map(([identifier, clientX, clientY = 0]) => ({ identifier, clientX, clientY }))
  const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { touches })
  Object.defineProperty(event, 'timeStamp', { value: at })
  row.dispatchEvent(event)
  return event.defaultPrevented
}
test.each<[string, () => unknown, string]>([
  ['the release', () => touch('touchend', 20), 'dropped at 2'],
  ['the system taking the finger', () => touch('touchcancel', 20), 'undone'],
  ['a second finger', () => touch('touchstart', 20, [1, 40], [2, 90]), 'undone'],
  ['its element unmounted', () => held.destroy(), 'undone'],
  ['the release of a row that is gone', () => (row.remove(), touch('touchend', 20)), 'dropped at 2'],
  ['the system taking a row that is gone', () => (row.remove(), touch('touchcancel', 20)), 'undone'],
])('%s ends a swipe, once', (_name, end, last) => {
  touch('touchstart', 0, [1, 0])
  expect(touch('touchmove', 5, [1, 6])).toBe(false)
  expect(touch('touchmove', 15, [1, 20])).toBe(true)
  touch('touchmove', 20, [1, 30])
  end()
  touch('touchmove', 30, [1, 60])
  touch('touchend', 40)
  expect(told).toEqual(['to 20', 'to 30', 'over', last])
})
test('a finger goes on after what it was set down on is gone', () => {
  touch('touchstart', 0, [1, 0])
  touch('touchmove', 5, [1, 20])
  row.remove()
  touch('touchmove', 10, [1, 40])
  touch('touchend', 15)
  expect(told).toEqual(['to 20', 'to 40', 'over', 'dropped at 4'])
})
test('a finger that something inside has taken moves nothing else, though it was followed already', () => {
  touch('touchstart', 0, [1, 0])
  touch('touchmove', 5, [1, 20])
  row.addEventListener('touchmove', (event) => event.preventDefault())
  touch('touchmove', 10, [1, 40])
  touch('touchmove', 15, [1, 60])
  touch('touchend', 20)
  expect(told).toEqual(['to 20', 'over', 'undone'])
})
test('a finger that scrolls is left alone until it is set down again', () => {
  touch('touchstart', 0, [1, 0])
  touch('touchmove', 5, [1, 0, 20])
  expect(touch('touchmove', 10, [1, 60, 20])).toBe(false)
  touch('touchend', 15)
  expect(told).toEqual(['over'])
})
