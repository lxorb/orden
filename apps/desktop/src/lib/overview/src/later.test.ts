import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { forgetLater, later, laterFirst, settled } from './later'

const frames: FrameRequestCallback[] = []
const timers: (() => void)[] = []
const ran: string[] = []
let now = 0
beforeEach(() => {
  ran.length = 0
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
  vi.stubGlobal('setTimeout', (run: () => void) => timers.push(run))
  vi.spyOn(performance, 'now').mockImplementation(() => now)
})
afterEach(() => {
  forgetLater()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const step = (name: string) => () => {
  ran.push(name)
  now += 5
}
function tick() {
  frames.splice(0).forEach((run) => run(now))
  timers.splice(0).forEach((run) => run())
}
test('work put first runs before the work already waiting, and each step stops at the frame budget', () => {
  later(step('a'))
  later(step('b'))
  laterFirst(step('c'))
  tick()
  expect(ran).toEqual(['c'])
  tick()
  tick()
  expect(ran).toEqual(['c', 'a', 'b'])
})
test('settled waits until every waiting piece of work has run, however many steps that takes', async () => {
  const names = ['a', 'b', 'c', 'd', 'e']
  for (const name of names) later(step(name))
  const calm = { now: false }
  void settled().then(() => (calm.now = true))
  let steps = 0
  while (!calm.now) {
    tick()
    await Promise.resolve()
    steps++
  }
  expect(ran).toEqual(names)
  expect(steps).toBe(names.length)
  await settled()
})
