import { expect, test } from 'vitest'
import { readPlaces, showsAllAtFirst } from './places.svelte'

test('what was written is read back, and what is not a place is left out', () => {
  expect(readPlaces({ a: { x: 1, y: 2, w: 3, h: 4 }, b: { x: 'no' }, c: null })).toEqual({
    a: { x: 1, y: 2, w: 3, h: 4 },
  })
  expect(readPlaces('nonsense')).toEqual({})
})
test('the overview opens on this space unless all spaces were chosen last', () => {
  expect(showsAllAtFirst(null)).toBe(false)
  expect(showsAllAtFirst('this')).toBe(false)
  expect(showsAllAtFirst('all')).toBe(true)
})
