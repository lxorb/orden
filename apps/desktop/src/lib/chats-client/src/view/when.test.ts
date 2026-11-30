import { describe, expect, test } from 'vitest'
import { laterChoices } from './when'

const local = (day: number, hour: number, minute = 0) => new Date(2026, 10, day, hour, minute).getTime()
describe('times to send later', () => {
  test('on a Monday morning: in an hour, this evening, tomorrow and next Monday', () => {
    const now = local(30, 10, 15)
    const choices = laterChoices(now)
    expect(choices.map((one) => one.at)).toEqual([now + 3_600_000, local(30, 18), local(31, 9), local(37, 9)])
    expect(choices[0]?.label).toMatch(/^In /)
    expect(choices[1]?.label).toMatch(/^Today at /)
    expect(choices[2]?.label).toMatch(/^Tomorrow at /)
    expect(choices[3]?.label).toMatch(/ at /)
  })
  test('on a Sunday night tomorrow is Monday, offered once, and the evening is gone', () => {
    const now = local(29, 21)
    expect(laterChoices(now).map((one) => one.at)).toEqual([now + 3_600_000, local(30, 9)])
  })
})
