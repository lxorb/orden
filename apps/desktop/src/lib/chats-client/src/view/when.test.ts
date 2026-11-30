import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { clockOf, laterChoices } from './when'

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
const at = new Date(2026, 10, 30, 22, 14).getTime()
test('the time beside a follow-up message is the bare clock, with no AM or PM in a 12 hour region (lxorb/orden-issues#1906)', () => {
  expect(clockOf(at, 'en-US')).toBe('10:14')
  expect(clockOf(at, 'en-GB-u-hc-h23')).toBe('22:14')
  expect(clockOf(at, 'ko-KR')).not.toMatch(/오/)
  expect(clockOf(new Date(2026, 10, 30, 9, 5).getTime(), 'en-US')).toBe('9:05')
})
test('it is the only clock the gutter shows, and it never wraps (lxorb/orden-issues#1906)', () => {
  const row = readFileSync(join(import.meta.dirname, 'MessageRow.svelte'), 'utf8')
  expect(row).toMatch(/<time class="hover-time".*>\{clockOf\(message\.at\)\}<\/time>/)
  expect(/\n {2}\.hover-time \{([^}]*)\}/.exec(row)?.[1]).toMatch(/white-space: nowrap/)
})
