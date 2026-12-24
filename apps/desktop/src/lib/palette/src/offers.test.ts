import { describe, expect, test } from 'vitest'
import { candidates, commandRow, type Row } from './kinds'
import { makeable, withOffers } from './offers'
import { command, named, tab, world } from './world.fixture'

const taken = new Set(['plan.md', 'uni/lecture 3.md'])
const PRINT = commandRow(command('print', 'Print'))
test.each([
  ['Groceries', { folder: '', name: 'Groceries.md' }],
  ['Groceries.md', { folder: '', name: 'Groceries.md' }],
  ['Uni / Lecture 4', { folder: 'Uni', name: 'Lecture 4.md' }],
  ['Uni\\Maths\\Sheet 1', { folder: 'Uni/Maths', name: 'Sheet 1.md' }],
  ['plan', null],
  ['Uni/lecture 3', null],
  ['  /  ', null],
  ['a\u0001b', null],
])('the note %j would make', (term, make) => {
  const row = makeable(term, taken)
  expect(row?.kind === 'make' ? row.make : row).toEqual(make)
})
describe('where the offers go', () => {
  const offered = (found: readonly Row[], term: string, make: Row | null = null) =>
    withOffers(found, term, true, make).map(named)
  test('after everything that was found, so Enter still takes the command', () => {
    expect(offered([PRINT], 'print it', makeable('print it', taken))).toEqual(['> Print', 'new print it'])
  })
  test('an address typed goes last, unless it is written out in full', () => {
    expect(offered([PRINT], 'svelte.dev')).toEqual(['> Print', 'go svelte.dev'])
    expect(offered([PRINT], 'https://svelte.dev')).toEqual(['go svelte.dev', '> Print'])
    expect(withOffers([PRINT], 'svelte.dev', false, null)).toEqual([PRINT])
  })
  test('an address a row already goes to is that row', () => {
    const rowsOf = (one: ReturnType<typeof tab>) => candidates(world({ tabs: [one] })).map(({ item }) => item)
    expect(offered(rowsOf(tab('w', 'Svelte', { kind: 'web', url: 'https://svelte.dev/' })), 'svelte.dev')).toEqual([
      'tab Svelte',
    ])
    expect(offered(rowsOf(tab('n', 'Plan')), `svelte.dev/${'a'.repeat(3000)}`)).toHaveLength(2)
  })
})
