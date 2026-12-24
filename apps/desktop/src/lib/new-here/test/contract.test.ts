import { expect, test } from 'vitest'
import { kindLines, newKinds, type NewKindRow } from '../src/api'
import { slotsOf } from '../src/new-kinds'

test('the kinds here are offered each once, in its line, with a letter of its own', () => {
  const kinds = newKinds()
  expect(new Set(kinds.map((one) => one.kind)).size).toBe(kinds.length)
  expect(new Set(kinds.map((one) => one.letter)).size).toBe(kinds.length)
  expect(kindLines(kinds).flat()).toHaveLength(kinds.length)
})
test('the wheel has a group per line there is, three at most, the last taking what is left (lxorb/orden-issues#2557)', () => {
  const groups = (...lines: string[]) =>
    slotsOf(lines.map((line) => ({ line }) as NewKindRow)).map((slot) => slot.map((one) => one.line).join(' '))
  expect(groups()).toEqual([])
  expect(groups('browser', 'notes')).toEqual(['notes', 'browser'])
  expect(groups('notes', 'browser', 'apps')).toEqual(['notes', 'browser', 'apps'])
  expect(groups('notes', 'notes', 'terminals', 'browser', 'apps')).toEqual(['notes notes', 'terminals', 'browser apps'])
})
