import { appliedEdits } from '@orden/markdown/edits'
import { describe, expect, test } from 'vitest'
import { doneCopyId, nextRepeat, tick } from './occurrence'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'

const ticked = (note: string, line: number, today: string) => appliedEdits(note, tick(note, line, today))
describe('ticking', () => {
  test('an ordinary task: the box alone, its words as they were (#1228)', () => {
    expect(ticked('a\n- [ ] Call the bank 📅 2026-10-06\nb', 1, '2026-10-04')).toBe(
      'a\n- [x] Call the bank 📅 2026-10-06\nb',
    )
  })
  test('a done task opens again, and so does a cancelled one', () => {
    expect(ticked('- [x] a ✅ 2026-10-01', 0, '2026-10-04')).toBe('- [ ] a')
    expect(ticked('- [-] a ❌ 2026-10-01', 0, '2026-10-04')).toBe('- [ ] a')
  })
  test('ticks the open sub-tasks with the parent, and leaves the done ones', () => {
    const note = ['- [ ] Move', '  - [ ] Boxes', '  - [x] Van ✅ 2026-10-01', '  Notes on it', '- [ ] Next'].join('\n')
    expect(ticked(note, 0, '2026-10-04')).toBe(
      ['- [x] Move', '  - [x] Boxes', '  - [x] Van ✅ 2026-10-01', '  Notes on it', '- [ ] Next'].join('\n'),
    )
  })
  test.each([
    ['every day', '2026-09-27', 'every day', '2026-10-05'],
    ['every week when done', '2026-09-20', 'every week when done', '2026-10-11'],
    ['every month', '2026-10-31', 'every month on the 31st', '2026-11-30'],
    ['every month on the 1st', '2023-01-01', 'every month on the 1st', '2026-11-01'],
    ['every day for 3 times', '2026-10-04', 'every day for 2 times', '2026-10-05'],
    ['every day for 2 times when done', '2026-10-04', 'every day for 1 time when done', '2026-10-05'],
  ])('%s, due %s, leaves the next one above', (rule, due, nextRule, next) => {
    expect(ticked(`- [ ] a 🔁 ${rule} 📅 ${due}`, 0, '2026-10-04')).toBe(
      `- [ ] a 🔁 ${nextRule} 📅 ${next}\n- [x] a 🔁 ${rule} 📅 ${due}`,
    )
  })
  test.each(['every day for 1 time', 'every day until 2026-10-04'])('%s is over with its last one', (rule) => {
    expect(ticked(`- [ ] a 🔁 ${rule} 📅 2026-10-04`, 0, '2026-10-04')).toBe(`- [x] a 🔁 ${rule} 📅 2026-10-04`)
  })
  test('a repeat with no date makes its next line with none, as the plugin does', () => {
    expect(ticked('- [ ] a 🔁 every day', 0, '2026-10-04')).toBe('- [ ] a 🔁 every day\n- [x] a 🔁 every day')
  })
  test('every date moves together, and a reminder at a moment with them', () => {
    const line =
      '- [ ] a [remind:: 15m, 2026-10-04 09:00] [deadline:: 2026-10-06] 🔁 every week ⏳ 2026-10-02 📅 2026-10-04'
    expect(ticked(line, 0, '2026-10-04').split('\n')[0]).toBe(
      '- [ ] a [remind:: 15m, 2026-10-11 09:00] [deadline:: 2026-10-13] 🔁 every week ⏳ 2026-10-09 📅 2026-10-11',
    )
  })
  test('a repeat brings its description and sub-tasks with it, open again, and its block id stays', () => {
    const note = [
      '- [ ] Clean 🔁 every week 📅 2026-10-04 ^abc',
      '  The whole flat.',
      '  - [ ] Kitchen',
      '  - [x] Bath ✅ 2026-10-03',
      '  Took long this time.',
      'after',
    ].join('\n')
    expect(ticked(note, 0, '2026-10-04')).toBe(
      [
        '- [ ] Clean 🔁 every week 📅 2026-10-11',
        '  The whole flat.',
        '  - [ ] Kitchen',
        '  - [ ] Bath',
        '- [x] Clean 🔁 every week 📅 2026-10-04 ^abc',
        '  The whole flat.',
        '  - [x] Kitchen',
        '  - [x] Bath ✅ 2026-10-03',
        '  Took long this time.',
        'after',
      ].join('\n'),
    )
  })
  test("the plugin's 🏁 delete: the done line goes, with its line break", () => {
    expect(ticked('- [ ] a 🏁 delete\nb', 0, '2026-10-04')).toBe('b')
    expect(ticked('a\r\n- [ ] x 🏁 delete\r\nb\r\n', 1, '2026-10-04')).toBe('a\r\nb\r\n')
    expect(ticked('- [ ] a 🔁 every day 🏁 delete 📅 2026-10-04\nb', 0, '2026-10-04')).toBe(
      '- [ ] a 🔁 every day 🏁 delete 📅 2026-10-05\nb',
    )
  })
  test('the next one has the line breaks of its note', () => {
    expect(ticked('a\r\n- [ ] b 🔁 every day 📅 2026-10-04\r\n', 1, '2026-10-04')).toBe(
      'a\r\n- [ ] b 🔁 every day 📅 2026-10-05\r\n- [x] b 🔁 every day 📅 2026-10-04\r\n',
    )
  })
  test('is nothing on a line that is not a task', () => {
    expect(tick('words', 0, '2026-10-04')).toEqual([])
    expect(tick('words', 3, '2026-10-04')).toEqual([])
  })
  test('reads a long note once, not once for each task', () => {
    const each = (count: number) => {
      const note = Array.from({ length: count }, (_, at) => `- [ ] task ${at} #t`).join('\n')
      for (let at = 0; at < count; at++) tick(note, at, '2026-11-07')
    }
    expect(growth(each, 1_000)).toBeLessThan(GROWS_AT_MOST)
  })
})
describe('a repeating todo done', () => {
  const at = (repeat: string, start: string | null, deadline: string | null, today: string) => {
    const next = nextRepeat({ repeat, start, deadline }, today)
    return next && [next.start, next.deadline]
  }
  test('counts from today with neither day', () => {
    expect(at('every month on the 1st', null, null, '2026-11-19')).toEqual(['2026-12-01', null])
    expect(at('every month when done', null, null, '2026-01-31')).toEqual(['2026-02-28', null])
  })
  test('is counted from its deadline when the rule names neither day or both', () => {
    expect(at('every friday', '2026-12-21', '2026-12-23', '2026-12-23')).toEqual(['2026-12-23', '2026-12-25'])
    expect(at('every 10 days when done', '2026-12-21', '2026-12-23', '2026-12-23')).toEqual([
      '2026-12-31',
      '2027-01-02',
    ])
  })
  test('is over with its last time, or on a rule it cannot read', () => {
    expect(at('every day for 1 time', '2026-11-19', null, '2026-11-19')).toBeNull()
    expect(at('now and then', '2026-11-19', null, '2026-11-19')).toBeNull()
  })
  test.each([
    ['every month', '2027-01-31', ['2027-02-28', '2027-03-31', '2027-04-30'], 'every month on the 31st'],
    ['every month', '2027-01-15', ['2027-02-15', '2027-03-15'], 'every month'],
    ['every month for 5 times', '2027-01-30', ['2027-02-28', '2027-03-30'], 'every month on the 30th for 3 times'],
    ['every month on the last', '2027-02-28', ['2027-03-31', '2027-04-30'], 'every month on the last'],
    ['every year', '2028-02-29', ['2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'], undefined],
  ])('%s from %s keeps its day across short months', (repeat, start, days, said) => {
    let todo = { repeat, start: start as string | null, deadline: null as string | null }
    const seen = days.map(() => {
      todo = nextRepeat(todo, todo.start ?? '') ?? todo
      return todo.start
    })
    expect(seen).toEqual(days)
    if (said) expect(todo.repeat).toBe(said)
  })
  const DAY = 86_400_000
  const weekday = (day: Date) => day.getUTCDay()
  const month = (day: Date) => day.getUTCMonth() + 1
  const last = (day: Date) => new Date(Date.UTC(day.getUTCFullYear(), month(day), 0)).getUTCDate()
  const RULES: [string, (day: Date) => boolean][] = [
    ['every friday', (day) => weekday(day) === 5],
    ['every friday when done', (day) => weekday(day) === 5],
    ['every 2 weeks on tuesday', (day) => weekday(day) === 2],
    ['every weekday', (day) => weekday(day) % 6 !== 0],
    ['every month on the 1st', (day) => day.getUTCDate() === 1],
    ['every month on the 1st and 15th', (day) => day.getUTCDate() % 14 === 1 && day.getUTCDate() < 16],
    ['every month on the 31st', (day) => day.getUTCDate() === last(day)],
    ['every 3 months on the last when done', (day) => day.getUTCDate() === last(day)],
    ['every month on the 2nd tuesday', (day) => weekday(day) === 2 && Math.ceil(day.getUTCDate() / 7) === 2],
    ['every february on the 29th', (day) => month(day) === 2 && day.getUTCDate() === last(day)],
  ]
  const isoAt = (day: number) => new Date(day * DAY).toISOString().slice(0, 10)
  test.each(RULES)(
    '%s: the next day it is counted from is one of the rule, and the other keeps its distance',
    (repeat, on) => {
      const named = (iso: string | null | undefined) => iso != null && on(new Date(`${iso}T00:00:00Z`))
      const wrong: string[] = []
      const first = Date.UTC(2027, 0, 1) / DAY
      for (let due = first; due < first + 800; due++) {
        for (const [index, before] of [-3, 0, 1, 2, 6, 10, 40].entries()) {
          const [start, deadline] = [isoAt(due - before), isoAt(due)]
          const today = isoAt(due + ([-4, 0, 5, 40][(due + index) % 4] ?? 0))
          const next = nextRepeat({ repeat, start, deadline }, today)
          const fromStart = named(start) && !named(deadline)
          const counted = fromStart ? next?.start : next?.deadline
          const apart = (Date.parse(next?.deadline ?? '') - Date.parse(next?.start ?? '')) / DAY
          if (!named(counted) || (counted ?? '') <= today || apart !== before)
            wrong.push(`${start} to ${deadline}, ticked ${today}: ${next?.start} to ${next?.deadline}`)
        }
      }
      expect(wrong).toEqual([])
    },
  )
})
test('the done copy of a repeat is named by the todo and the day it closes, and fits an inbox id', () => {
  const todo = { id: 't0123456789abcde', start: '2026-11-20', deadline: null }
  expect(doneCopyId(todo, '2026-11-21')).toBe('t0123456789abcde-2026-11-20')
  expect(doneCopyId({ ...todo, deadline: '2026-11-25' }, '2026-11-21')).toBe('t0123456789abcde-2026-11-25')
  expect(doneCopyId({ ...todo, start: null }, '2026-11-21')).toBe('t0123456789abcde-2026-11-21')
  expect(doneCopyId({ ...todo, id: 'x'.repeat(80) }, '2026-11-21')).toBe(`${'x'.repeat(53)}-2026-11-20`)
})
