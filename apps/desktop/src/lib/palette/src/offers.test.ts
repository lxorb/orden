import { describe, expect, test } from 'vitest'
import { candidates, commandRow } from './kinds'
import { makeable, noteToMake, withOffers } from './offers'
import { command, named, tab, world } from './world.fixture'

const taken = new Set(['plan.md', 'uni/lecture 3.md'])
const PRINT = commandRow(command('print', 'Print'))
const made = (term: string) => {
  const row = makeable(term, taken)
  return row?.kind === 'make' ? row.make : null
}
describe('the note a name typed would make', () => {
  test.each([
    ['Groceries', '', 'Groceries.md'],
    ['Groceries.md', '', 'Groceries.md'],
    ['Uni / Lecture 4', 'Uni', 'Lecture 4.md'],
    ['Uni\\Maths\\Sheet 1', 'Uni/Maths', 'Sheet 1.md'],
    ['What?', '', 'What?.md'],
    ['CON/Notes', 'CON', 'Notes.md'],
    ['AGENTS', '', 'AGENTS.md'],
  ])('%s is offered', (term, folder, name) => {
    expect(made(term)).toEqual({ folder, name })
  })
  test('is not offered for one the space already has, whatever its case', () => {
    expect(made('plan')).toBeNull()
    expect(made('Uni/lecture 3')).toBeNull()
  })
  test('is not offered where a part could not be written', () => {
    for (const term of ['', '  /  ', 'a\u0001b']) expect(noteToMake(term)).toBeNull()
  })
})
describe('where the offers go', () => {
  const offered = (found: Parameters<typeof withOffers>[0], term: string, make = makeable(term, taken)) =>
    withOffers(found, term, true, make).map(named)
  test('after everything that was found, so Enter still takes the command', () => {
    expect(offered([PRINT], 'print it')).toEqual(['> Print', 'new print it'])
    expect(offered([], 'Groceries')).toEqual(['new Groceries'])
  })
  test('an address typed goes last, unless it is written out in full', () => {
    expect(offered([PRINT], 'svelte.dev', null)).toEqual(['> Print', 'go svelte.dev'])
    expect(offered([PRINT], 'https://svelte.dev', null)).toEqual(['go svelte.dev', '> Print'])
    expect(withOffers([PRINT], 'svelte.dev', false, null)).toEqual([PRINT])
  })
  test('an address a row already goes to is that row', () => {
    const open = tab('w', 'Svelte', { kind: 'web', url: 'https://svelte.dev/' })
    const rows = candidates(world({ tabs: [open] })).map((one) => one.item)
    expect(offered(rows, 'svelte.dev', null)).toEqual(['tab Svelte'])
    const note = candidates(world({ tabs: [tab('n', 'Plan')] })).map((one) => one.item)
    expect(offered(note, `svelte.dev/${'a'.repeat(3000)}`, null)).toHaveLength(2)
  })
})
