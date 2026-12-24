import { describe, expect, test } from 'vitest'
import { TODO_LIMITS } from '../todo-changes'
import { parseTodo } from './index'

const NOW = new Date(2026, 9, 7, 10, 0)
const todo = (text: string, options = {}, langs = ['en']) => parseTodo(text, langs, NOW, options)
const said = (text: string, lang = 'en', now = NOW) => {
  const { chips, labels, ...rest } = parseTodo(text, [lang], now)
  if (chips.length === 0) throw new Error(`nothing read in ${text}`)
  return { ...rest, ...(labels.length ? { labels } : {}) }
}
const nothing = (title: string) => ({ title, labels: [], chips: [] })

describe('the day a todo starts on', () => {
  test.each([
    ['today', '2026-10-07'],
    ['tmr', '2026-10-08'],
    ['day after tomorrow', '2026-10-09'],
    ['monday', '2026-10-12'],
    ['wednesday', '2026-10-07'],
    ['next wed', '2026-10-14'],
    ['this friday', '2026-10-09'],
    ['on sun', '2026-10-11'],
    ['wednesday next week', '2026-10-14'],
    ['next week', '2026-10-12'],
    ['next month', '2026-11-01'],
    ['next year', '2027-01-01'],
    ['this weekend', '2026-10-10'],
    ['next weekend', '2026-10-17'],
    ['end of month', '2026-10-31'],
    ['in 3 days', '2026-10-10'],
    ['in a week', '2026-10-14'],
    ['in 2 months', '2026-12-07'],
    ['oct 9', '2026-10-09'],
    ['9th of october', '2026-10-09'],
    ['oct 6', '2027-10-06'],
    ['oct 9 2028', '2028-10-09'],
    ['feb 29', '2028-02-29'],
    ['on the 5th', '2026-11-05'],
    ['9/10', '2026-10-09'],
    ['2026-10-09', '2026-10-09'],
  ])('%s', (day, start) => {
    expect(todo(`Pay rent ${day}`)).toEqual({
      title: 'Pay rent',
      labels: [],
      start,
      chips: [{ kind: 'when', says: ['start'], from: 9, to: 9 + day.length }],
    })
  })
  test.each([
    ['heute', '2026-10-07'],
    ['übermorgen', '2026-10-09'],
    ['am Mo', '2026-10-12'],
    ['nächsten Freitag', '2026-10-09'],
    ['Freitag nächster Woche', '2026-10-16'],
    ['am Wochenende', '2026-10-10'],
    ['Ende des Monats', '2026-10-31'],
    ['in einer Woche', '2026-10-14'],
    ['9. Okt', '2026-10-09'],
    ['am 9. Oktober 2027', '2027-10-09'],
    ['am 15.', '2026-10-15'],
    ['6.10.', '2027-10-06'],
    ['tomorrow', '2026-10-08'],
  ])('%s', (day, start) => {
    expect(said(`Miete ${day}`, 'de')).toEqual({ title: 'Miete', start })
  })
  test('a date in figures is read the way the language writes it', () => {
    expect(said('Pay 9/10', 'en-US')).toEqual({ title: 'Pay', start: '2027-09-10' })
  })
  test('the next weekend from a Saturday is the one after', () => {
    expect(said('Clean next weekend', 'en', new Date(2026, 9, 10, 10, 0)).start).toBe('2026-10-17')
  })
  test('a passed day stays words, and leaves a later one its place', () => {
    for (const text of ['Read the notes of yesterday', 'Read 2020-01-01', 'Notes of 6/10/2026 at 13:00'])
      expect(todo(text)).toEqual(nothing(text))
    expect(said('Send tomorrow the notes of yesterday')).toEqual({
      title: 'Send the notes of yesterday',
      start: '2026-10-08',
    })
  })
  test('the last of two days is the day, the first stays words', () => {
    expect(said('Plan friday party tomorrow')).toEqual({ title: 'Plan friday party', start: '2026-10-08' })
  })
})
test.each([
  ['call tomorrow at 4pm', 'en', { start: '2026-10-08', startTime: '16:00' }],
  ['call at 4 pm tomorrow', 'en', { start: '2026-10-08', startTime: '16:00' }],
  ['call tomorrow at 4', 'en', { start: '2026-10-08', startTime: '16:00' }],
  ['call fri at noon', 'en', { start: '2026-10-09', startTime: '12:00' }],
  ['call 13:00 12/11/2026', 'en', { start: '2026-11-12', startTime: '13:00' }],
  ['call Freitag 14 Uhr', 'de', { start: '2026-10-09', startTime: '14:00' }],
  ['call morgen um 7.05', 'de', { start: '2026-10-08', startTime: '07:05' }],
  ['call morgen am Abend', 'de', { start: '2026-10-08', startTime: '19:00' }],
  ['call by friday', 'en', { deadline: '2026-10-09' }],
  ['call by the 5th', 'en', { deadline: '2026-11-05' }],
  ['call by 2020-01-01', 'en', { deadline: '2020-01-01' }],
  ['call by 4pm friday', 'en', { deadline: '2026-10-09', deadlineTime: '16:00' }],
  ['call bis zum 5.', 'de', { deadline: '2026-11-05' }],
  ['call { oct 20 }', 'en', { deadline: '2026-10-20' }],
  ['call {friday 13:00}', 'en', { deadline: '2026-10-09', deadlineTime: '13:00' }],
])('a time is on the day it is said with, and by, due, bis or braces make the deadline: %s', (text, lang, read) => {
  expect(said(text, lang)).toEqual({ title: 'call', ...read })
})
describe('a repeat', () => {
  test.each([
    ['daily', 'every day', '2026-10-07'],
    ['every workday', 'every weekday', '2026-10-07'],
    ['every other week', 'every 2 weeks', '2026-10-07'],
    ['every 3rd day', 'every 3 days', '2026-10-07'],
    ['every! 3 days', 'every 3 days when done', '2026-10-07'],
    ['every mon, fri', 'every week on Monday, Friday', '2026-10-09'],
    ['every first monday', 'every month on the 1st Monday', '2026-11-02'],
    ['every last friday', 'every month on the last Friday', '2026-10-30'],
    ['every 15th of the month', 'every month on the 15th', '2026-10-15'],
    ['every 14th of February', 'every February on the 14th', '2027-02-14'],
    ['every day until dec 24', 'every day until December 24, 2026', '2026-10-07'],
    ['every monday starting oct 19', 'every week on Monday', '2026-10-19'],
    ['every 2 weeks from 2026-10-01', 'every 2 weeks', '2026-10-15'],
    ['every week fri', 'every week', '2026-10-09'],
    ['every last saturday', 'every month on the last Saturday', '2026-10-31'],
    ['every wednesdays', 'every week on Wednesday', '2026-10-07'],
  ])('%s', (rule, repeat, start) => {
    expect(said(`Water ${rule}`)).toEqual({ title: 'Water', repeat, start })
  })
  test.each([
    ['werktags', 'every weekday', '2026-10-07'],
    ['montags', 'every week on Monday', '2026-10-12'],
    ['jede zweite Woche', 'every 2 weeks', '2026-10-07'],
    ['alle drei Tage', 'every 3 days', '2026-10-07'],
    ['jeden! Tag', 'every day when done', '2026-10-07'],
    ['jeden Mo und Fr', 'every week on Monday, Friday', '2026-10-09'],
    ['jeden 1. Montag', 'every month on the 1st Monday', '2026-11-02'],
    ['jeden letzten Freitag des Monats', 'every month on the last Friday', '2026-10-30'],
    ['jeden 14. Februar', 'every February on the 14th', '2027-02-14'],
    ['jeden Tag bis morgen', 'every day until October 8, 2026', '2026-10-07'],
    ['jeden Montag ab 19.10.', 'every week on Monday', '2026-10-19'],
    ['jeden Mai', 'every May', '2027-05-07'],
  ])('%s', (rule, repeat, start) => {
    expect(said(`Gießen ${rule}`, 'de')).toEqual({ title: 'Gießen', repeat, start })
  })
  test.each([
    ['every day at 9', 'en', 'every day', '2026-10-08', '09:00'],
    ['every day at 11', 'en', 'every day', '2026-10-07', '11:00'],
    ['every day starting today at 9', 'en', 'every day', '2026-10-07', '09:00'],
    ['every day at 9 until dec 24', 'en', 'every day until December 24, 2026', '2026-10-08', '09:00'],
    ['every evening', 'en', 'every day', '2026-10-07', '19:00'],
    ['every monday morning', 'en', 'every week on Monday', '2026-10-12', '09:00'],
    ['jeden Morgen um 7', 'de', 'every day', '2026-10-08', '07:00'],
    ['jeden Dienstag Abend', 'de', 'every week on Tuesday', '2026-10-13', '19:00'],
  ])('%s has its time, and starts at the next one still to come', (rule, lang, repeat, start, startTime) => {
    expect(said(`Run ${rule}`, lang)).toEqual({ title: 'Run', repeat, start, startTime })
  })
  test('on a day the month never has is none', () => {
    expect(said('Party every feb 30').repeat).not.toContain('30')
  })
  test('leaves the word that joins the next thing, and one of no days is none', () => {
    expect(said('Run every friday and rest').title).toBe('Run and rest')
    expect(todo('Lauf alle 0 Tage', 'de')).toEqual(nothing('Lauf alle 0 Tage'))
  })
})
describe('the marks', () => {
  test.each([
    ['P1', 3],
    ['!!!', 3],
    ['p2', 2],
    ['p3', 1],
    ['p4', 0],
  ])('%s is priority %i on the Orden scale', (word, priority) => {
    expect(said(`Pay rent ${word}`)).toEqual({ title: 'Pay rent', priority })
  })
  test('labels come from # @ and %, but a word too long for one stays in the title', () => {
    expect(said('Buy milk #a @x %y #a')).toEqual({ title: 'Buy milk', labels: ['a', 'x', 'y'] })
    const longest = 'x'.repeat(TODO_LIMITS.label)
    expect(said(`Pay #${longest}`)).toEqual({ title: 'Pay', labels: [longest] })
    expect(todo(`Pay #${longest}x`)).toEqual(nothing(`Pay #${longest}x`))
  })
  test('all of them in one line, each with its place in it', () => {
    const text = '  Call   mum tomorrow 4pm #family p1 every sunday '
    const { chips, ...read } = todo(text)
    expect(read).toEqual({
      title: 'Call mum',
      start: '2026-10-08',
      startTime: '16:00',
      labels: ['family'],
      priority: 3,
      repeat: 'every week on Sunday',
    })
    expect(chips.map((chip) => [chip.kind, text.slice(chip.from, chip.to)])).toEqual([
      ['when', 'tomorrow 4pm'],
      ['tag', '#family'],
      ['priority', 'p1'],
      ['repeat', 'every sunday'],
    ])
  })
  test('what was turned back into words or escaped stays words', () => {
    expect(todo('Read tomorrow', { keep: [{ from: 5, to: 13 }] })).toEqual(nothing('Read tomorrow'))
    expect(
      todo('Tip #tips @bob', {
        escaped: [
          { from: 4, to: 5 },
          { from: 10, to: 11 },
        ],
      }),
    ).toEqual(nothing('Tip #tips @bob'))
  })
})
test.each([
  'Sit in the sun',
  'Wed in May',
  'Buy May issue',
  'every time I try',
  'Mark p5 as done',
  'email anna@example.com',
  'Learn C#',
  'Call in constructor',
  'Water plants at 9am',
  'Water plants tonight',
  'Water plants for 30 min',
  'Water plants +bob',
  'Water plants !tomorrow',
  '',
])('%s is all title', (text) => {
  expect(todo(text)).toEqual(nothing(text))
})
test.each(['So ein Tag', 'Fr. Müller anrufen', 'Alle Kinder abholen', 'Kapitel 3. lesen', 'Notizen von gestern'])(
  '%s is all title',
  (text) => {
    expect(todo(text, {}, ['de'])).toEqual(nothing(text))
  },
)
