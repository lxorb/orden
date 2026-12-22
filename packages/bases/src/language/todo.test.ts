import { describe, expect, test } from 'vitest'
import { TODO_LIMITS } from '../todo-changes'
import { parseQuickAdd, parseTodo } from './index'

const NOW = new Date(2026, 9, 7, 10, 0)
const todo = (text: string, options = {}) => parseTodo(text, ['en'], NOW, options)

describe('a todo typed in one line', () => {
  test('a word too long for a label stays in the title', () => {
    const longest = 'x'.repeat(TODO_LIMITS.label)
    expect(todo(`Pay #${longest}`)).toMatchObject({ title: 'Pay', labels: [longest] })
    expect(todo(`Pay #${longest}x`)).toEqual({ title: `Pay #${longest}x`, labels: [], chips: [] })
  })
  test.each([
    ['Pay rent today', '2026-10-07'],
    ['Pay rent tomorrow', '2026-10-08'],
    ['Pay rent next monday', '2026-10-12'],
    ['Pay rent 30 nov', '2026-11-30'],
    ['Pay rent in 3 days', '2026-10-10'],
    ['Pay rent fri', '2026-10-09'],
  ])('%s starts on a day', (text, start) => {
    expect(todo(text)).toEqual({
      title: 'Pay rent',
      labels: [],
      start,
      chips: [{ kind: 'when', from: 9, to: text.length }],
    })
  })
  test.each([
    ['Pay rent {march 30}', '2027-03-30'],
    ['Pay rent by friday', '2026-10-09'],
  ])('%s is due by a day', (text, deadline) => {
    expect(todo(text)).toEqual({
      title: 'Pay rent',
      labels: [],
      deadline,
      chips: [{ kind: 'deadline', from: 9, to: text.length }],
    })
  })
  test.each([
    ['p1', 3],
    ['p2', 2],
    ['p3', 1],
    ['p4', 0],
  ])('%s is priority %i on the Orden scale', (word, priority) => {
    expect(todo(`Pay rent ${word}`)).toMatchObject({ title: 'Pay rent', priority })
  })
  test('labels come from # @ and %', () => {
    expect(todo('Buy milk #a #b')).toMatchObject({ title: 'Buy milk', labels: ['a', 'b'] })
    expect(todo('Buy milk @x %y')).toMatchObject({ title: 'Buy milk', labels: ['x', 'y'] })
  })
  test.each([
    ['call at 4pm tomorrow', { title: 'call', start: '2026-10-08', startTime: '16:00' }],
    ['Call mum tomorrow at 4pm', { title: 'Call mum', start: '2026-10-08', startTime: '16:00' }],
    ['Call mum 13:00 12/11/2026', { title: 'Call mum', start: '2026-11-12', startTime: '13:00' }],
    ['Call mum every day at 9am', { title: 'Call mum', start: '2026-10-08', startTime: '09:00', repeat: 'every day' }],
    ['Pay rent by friday 13:00', { title: 'Pay rent', deadline: '2026-10-09', deadlineTime: '13:00' }],
    ['Pay rent by 4pm friday', { title: 'Pay rent', deadline: '2026-10-09', deadlineTime: '16:00' }],
    ['Pay rent {friday 13:00}', { title: 'Pay rent', deadline: '2026-10-09', deadlineTime: '13:00' }],
  ])('%s has a time on its day', (text, read) => {
    expect(todo(text)).toEqual({ labels: [], chips: [expect.anything()], ...read })
  })
  test.each([
    'Read the notes of yesterday',
    'Read 2020-01-01',
    'Read the notes of 1 dec 2020',
    'Read the notes of 6/10/2026 at 13:00',
    'Notizen von gestern',
  ])('%s keeps its passed day as words, since a todo starts today or later', (text) => {
    expect(parseTodo(text, ['en', 'de'], NOW)).toEqual({ title: text, labels: [], chips: [] })
  })
  test('a passed day typed beside a later one leaves the later one, and a passed deadline is taken', () => {
    expect(todo('Send tomorrow the notes of yesterday')).toMatchObject({
      title: 'Send the notes of yesterday',
      start: '2026-10-08',
    })
    expect(todo('Pay rent by 2020-01-01')).toMatchObject({ title: 'Pay rent', deadline: '2020-01-01' })
  })
  test('a repeat from a passed day starts on its next day from today', () => {
    expect(todo('Pay rent every 2 weeks from 2026-10-01')).toMatchObject({ title: 'Pay rent', start: '2026-10-15' })
    expect(todo('Pay rent every day from 2020-01-01')).toMatchObject({ title: 'Pay rent', start: '2026-10-07' })
  })
  test.each([
    'Water plants !tomorrow',
    'Water plants for 30 min',
    'Water plants +bob',
    'Water plants at 9am',
    'Water plants tonight',
  ])('%s is all title, with no day written out', (text) => {
    expect(todo(text)).toEqual({ title: text, labels: [], chips: [] })
  })
  test.each([
    ['Water plants every day', 'every day', '2026-10-07'],
    ['Water plants every 3 days', 'every 3 days', '2026-10-07'],
    ['Water plants every month on the 1st', 'every month on the 1st', '2026-11-01'],
    ['Water plants every! 10 days', 'every 10 days when done', '2026-10-07'],
    ['Water plants every monday', 'every week on Monday', '2026-10-12'],
  ])('%s repeats, starting on its first day', (text, repeat, start) => {
    expect(todo(text)).toEqual({
      title: 'Water plants',
      labels: [],
      start,
      repeat,
      chips: [{ kind: 'repeat', from: 13, to: text.length }],
    })
  })
  test('kept and escaped spans stay words', () => {
    expect(todo('Read tomorrow', { keep: [{ from: 5, to: 13 }] })).toEqual({
      title: 'Read tomorrow',
      labels: [],
      chips: [],
    })
    expect(todo('Read #a', { escaped: [{ from: 5, to: 7 }] })).toEqual({ title: 'Read #a', labels: [], chips: [] })
  })
  test('the title closes the gaps the fields leave', () => {
    expect(todo('  Call   mum  p1   now  ').title).toBe('Call mum now')
    expect(todo('tomorrow Call mum #home')).toMatchObject({ title: 'Call mum', start: '2026-10-08', labels: ['home'] })
  })
  test('the full quick add still reads times, repeats and the rest', () => {
    expect(parseQuickAdd('Call mum tomorrow at 4pm every monday +bob', ['en'], NOW).fields).toMatchObject({
      time: '16:00',
      recurrence: expect.any(String),
      assignee: 'bob',
    })
  })
})
