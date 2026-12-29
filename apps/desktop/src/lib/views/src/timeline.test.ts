import { describe, expect, test } from 'vitest'
import { noteValues, type Row, type Value } from '@orden/bases'
import { type Bar, barOf, dragged } from './timeline'

function inZone(zone: string, run: () => void): void {
  const was = process.env.TZ
  process.env.TZ = zone
  try {
    run()
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
}
const row = { kind: 'note' } as unknown as Row
function barFor(written: string) {
  const value: Value = noteValues(`due: ${written}`).due ?? null
  const bar = barOf(row, { start: 'due' }, () => value)
  if (!bar) throw new Error('no bar')
  return bar
}
describe('a bar for a date written with its offset', () => {
  test('moved a day keeps the offset it was written with', () => {
    inZone('America/Los_Angeles', () => {
      expect(dragged(barFor('2026-03-10T23:00:00+09:00'), 'move', 1)).toEqual({
        due: '2026-03-11T23:00+09:00',
      })
      expect(dragged(barFor('2026-11-15T17:00:00Z'), 'move', 2)).toEqual({
        due: '2026-11-17T17:00Z',
      })
    })
  })
  test('sits on the day it falls on here, and moves the day it was written on', () => {
    inZone('America/Los_Angeles', () => {
      const bar = barFor('2026-03-10T02:00:00+09:00')
      expect(bar.start).toBe('2026-03-09')
      expect(dragged(bar, 'move', 1)).toEqual({ due: '2026-03-11T02:00+09:00' })
    })
  })
  test('without an offset or seconds keeps its hour and minutes as written', () => {
    inZone('Asia/Tokyo', () => {
      expect(dragged(barFor('2026-03-10T23:00'), 'move', 1)).toEqual({ due: '2026-03-11T23:00' })
      expect(dragged(barFor('2026-03-10'), 'move', -1)).toEqual({ due: '2026-03-09' })
    })
  })
})
const noteRow = { kind: 'note', note: {} } as unknown as Row
const PLAIN = { fromTime: '', toTime: '', fromShift: 0, toShift: 0 }
const single = (field: string): Bar => ({
  row: noteRow,
  start: '2026-03-05',
  end: '2026-03-05',
  from: field,
  to: field,
  ...PLAIN,
})
test('an edge of a note bar with no end property moves no date', () => {
  expect(dragged(single('note.date'), 'end', 3)).toEqual({})
  expect(dragged(single('note.date'), 'start', -2)).toEqual({})
})
test('a bar with two ends still stretches the end it is dragged by', () => {
  const bar: Bar = {
    row: noteRow,
    start: '2026-03-05',
    end: '2026-03-07',
    from: 'note.start',
    to: 'note.end',
    ...PLAIN,
  }
  expect(dragged(bar, 'end', 1)).toEqual({ 'note.end': '2026-03-08' })
  expect(dragged(bar, 'start', -1)).toEqual({ 'note.start': '2026-03-04' })
  expect(dragged(bar, 'move', 1)).toEqual({ 'note.start': '2026-03-06', 'note.end': '2026-03-08' })
})
test('an edge of a bar drawn from a date the view names, with no end, writes nothing', () => {
  const bar = barOf(noteRow, { start: 'note.due' }, () => ({
    kind: 'date',
    iso: '2026-03-05',
  }))
  if (!bar) throw new Error('no bar')
  expect(dragged(bar, 'end', 3)).toEqual({})
  expect(dragged(bar, 'start', -2)).toEqual({})
  expect(dragged(bar, 'move', 1)).toEqual({ 'note.due': '2026-03-06' })
})
