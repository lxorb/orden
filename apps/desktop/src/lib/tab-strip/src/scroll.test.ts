import { describe, expect, test } from 'vitest'
import { revealed, wheelAlong } from './scroll'

const turn = (deltaY: number, rest: Partial<Parameters<typeof wheelAlong>[0]> = {}) => ({
  deltaX: 0,
  deltaY,
  deltaMode: 0,
  ctrlKey: false,
  ...rest,
})
describe('the open tab brought into view', () => {
  test('leaves a strip alone that already shows it', () => {
    expect(revealed(100, 500, 2000, 200, 400)).toBe(100)
  })
  test('goes only as far as it has to, from either side', () => {
    expect(revealed(100, 500, 2000, 800, 1000)).toBe(500)
    expect(revealed(900, 500, 2000, 200, 400)).toBe(200)
  })
  test('never past either end of the strip', () => {
    expect(revealed(0, 500, 2000, 1900, 2100)).toBe(1500)
    expect(revealed(400, 500, 2000, -20, 100)).toBe(0)
  })
  test('takes a strip whose tabs all fit back to its start', () => {
    expect(revealed(300, 500, 500, 100, 200)).toBe(0)
    expect(revealed(300, 500, 400, 100, 200)).toBe(0)
  })
})
describe('the wheel over a strip too full to show every tab', () => {
  test('goes along it as far as the wheel turned, towards the end going down', () => {
    expect(wheelAlong(turn(100), 600)).toBe(100)
    expect(wheelAlong(turn(-100), 600)).toBe(-100)
  })
  test('counts a wheel that turns in lines or pages', () => {
    expect(wheelAlong(turn(3, { deltaMode: 1 }), 600)).toBe(120)
    expect(wheelAlong(turn(1, { deltaMode: 2 }), 600)).toBe(600)
  })
  test('leaves a sideways turn and a zoom alone', () => {
    expect(wheelAlong(turn(10, { deltaX: 40 }), 600)).toBe(0)
    expect(wheelAlong(turn(100, { ctrlKey: true }), 600)).toBe(0)
  })
})
