import { expect, test } from 'vitest'
import { spaceGroups } from './nav.svelte'

test('own spaces come before shared ones, each keeping its order', () => {
  const spaces = [
    { id: 'w', shared: true },
    { id: 'h', shared: false },
    { id: 'c', shared: true },
    { id: 'd', shared: false },
  ]
  expect(spaceGroups(spaces).map((group) => group.map((one) => one.id))).toEqual([
    ['h', 'd'],
    ['w', 'c'],
  ])
})
