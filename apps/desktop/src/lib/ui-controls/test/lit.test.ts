import { expect, test } from 'vitest'
import { stepped } from '../../ui-kit/src/api'
import { Lit } from '../src/api'

function over(words: string) {
  const held = { rows: words.split('') }
  return { held, lit: new Lit(() => held.rows, String) }
}
test('what is lit stays lit wherever it goes, and nothing takes its place when it is gone', () => {
  const { held, lit } = over('abc')
  lit.set(1)
  held.rows = ['x', 'c', 'b']
  expect([lit.at, lit.row]).toEqual([2, 'b'])
  held.rows = ['x', 'c']
  expect([lit.at, lit.row, lit.chosen]).toEqual([-1, undefined, true])
  lit.step('ArrowDown')
  expect(lit.row).toBe('x')
})
test('steps go round at both ends, and start at the end they come from', () => {
  const { held, lit } = over('abc')
  lit.step('ArrowUp')
  expect(lit.row).toBe('c')
  lit.step('ArrowDown')
  expect(lit.row).toBe('a')
  lit.step('ArrowUp')
  expect(lit.row).toBe('c')
  held.rows = []
  lit.step('ArrowDown')
  expect(lit.chosen).toBe(false)
})
test('what the person takes away hands the light to the one that takes its place', async () => {
  const { held, lit } = over('abc')
  lit.set(1)
  await lit.past(() => (held.rows = ['a', 'c']))
  expect(lit.row).toBe('c')
  await lit.past(() => (held.rows = ['a']))
  expect(lit.row).toBe('a')
  await lit.past(() => (held.rows = []))
  expect(lit.chosen).toBe(false)
})
test.each([
  ['ArrowDown', 0, 4, false, 1],
  ['ArrowUp', 2, 4, false, 1],
  ['Home', 2, 4, false, 0],
  ['End', 1, 4, false, 3],
  ['ArrowDown', 3, 4, false, 3],
  ['ArrowUp', 0, 4, false, 0],
  ['ArrowDown', 3, 4, true, 0],
  ['ArrowUp', 0, 4, true, 3],
  ['ArrowDown', null, 4, false, 0],
  ['ArrowUp', null, 4, false, 3],
  ['Home', null, 4, false, 0],
  ['End', null, 4, false, 3],
  ['Enter', 1, 4, false, null],
  ['a', 1, 4, false, null],
  ['ArrowRight', 1, 4, false, null],
  ['PageDown', 1, 4, false, null],
  ['ArrowDown', null, 0, false, null],
  ['End', null, 0, false, null],
  ['ArrowDown', 0, 1, true, 0],
  ['ArrowUp', 0, 1, true, 0],
])(
  '%s from %s of %i (wrapping: %s) walks to %s: steps, ends, stops or wraps, and leaves other keys alone',
  (key, from, count, wraps, to) => {
    expect(stepped(key, from, count, wraps)).toBe(to)
  },
)
