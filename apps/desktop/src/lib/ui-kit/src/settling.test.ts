import { describe, expect, test } from 'vitest'
import { goesOver, settleMs } from './api'

const WIDTH = 300
describe('where a drag ends when the finger lifts', () => {
  test.each([
    ['dragged past halfway', WIDTH / 2 + 1, 0, true],
    ['short of halfway', WIDTH / 2 - 1, 0, false],
    ['a flick from barely anywhere', 30, 1.2, true],
    ['a flick back from almost fully open', WIDTH - 20, -1.2, false],
    ['a slow drag past halfway', WIDTH - 10, -0.05, true],
    ['nothing dragged and nothing thrown', 0, 0, false],
  ])('%s', (_name, at, speed, over) => {
    expect(goesOver(at, WIDTH, speed)).toBe(over)
  })
})
describe('how long it settles', () => {
  test('the less is left to travel, the shorter', () => {
    expect([0, 150, 300].map((left) => settleMs(left, WIDTH, 0))).toEqual([200, 290, 380])
  })
  test('never slower than the finger threw it, and a finger going the other way does not hurry it', () => {
    expect(settleMs(150, WIDTH, 0.6)).toBe(290)
    expect(settleMs(150, WIDTH, 2.25)).toBe(150)
    expect(settleMs(150, WIDTH, -2.25)).toBe(290)
  })
})
