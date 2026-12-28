import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { pullsAway } from './api'

let sheet: HTMLElement
let top = 0
const closed = vi.fn()
const pulled = () => parseFloat(sheet.style.translate.split(' ')[1] ?? '0') || 0
const touch = (kind: string, ...ys: number[]) =>
  sheet.dispatchEvent(
    Object.assign(new Event(kind, { bubbles: true, cancelable: true }), {
      touches: ys.map((clientY) => ({ identifier: 1, clientX: 0, clientY })),
    }),
  )
beforeEach(() => {
  vi.useFakeTimers()
  closed.mockClear()
  sheet = document.body.appendChild(document.createElement('div'))
  Object.defineProperty(sheet, 'offsetHeight', { value: 400 })
  sheet.getBoundingClientRect = () => new DOMRect(0, sheet.style.transition === 'none' ? pulled() : top)
  pullsAway(sheet, closed)
})
afterEach(() => {
  sheet.remove()
  vi.useRealTimers()
})
test.each([
  ['back up', 60],
  ['away', 200],
])('a sheet settling %s is taken from where it is drawn, and then stays or goes as it is let go', async (_way, to) => {
  touch('touchstart', 10)
  touch('touchmove', 10 + to)
  touch('touchend')
  top = 45
  await elapse(100)
  touch('touchstart', 50)
  touch('touchmove', 55)
  expect(pulled()).toBe(50)
  await elapse(1000)
  expect(closed).not.toHaveBeenCalled()
  touch('touchmove', 25)
  expect(pulled()).toBe(20)
  touch('touchend')
  await elapse(1000)
  expect(closed).not.toHaveBeenCalled()
  expect(pulled()).toBe(0)
})
