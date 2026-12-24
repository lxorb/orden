import { MOST_ITEMS, TOO_MANY_ITEMS } from '@orden/pass/wire'
import { expect, test } from 'vitest'
import { keptWithin, overLimit } from './limits'
import { refOf, type ItemRow } from './local'
import type { Held } from './rows'

const row = (vault: string, at: number, deleted = false) =>
  ({ vault, id: `item-${String(at)}`, body: 'a', deleted }) as ItemRow
const heldOf = (...items: ItemRow[]) =>
  ({ vaults: new Map(), places: new Map(items.map((one) => [refOf(one), { row: one }])) }) as unknown as Held
test('a vault takes no item over what the account holds, and lets go of some when it has too many', () => {
  const full = Array.from({ length: MOST_ITEMS }, (_, at) => row('home', at))
  const other = row('work', MOST_ITEMS)
  const next = row('home', MOST_ITEMS)
  expect(overLimit(heldOf(...full, other))).toBeNull()
  expect(() => keptWithin(heldOf(...full), { items: [next] })).toThrow(TOO_MANY_ITEMS)
  expect(() => keptWithin(heldOf(...full), { items: [other, row('home', 0)] })).not.toThrow()
  const crowded = Array.from({ length: MOST_ITEMS + 1 }, (_, at) => row('work', at))
  const moved = { items: [row('work', MOST_ITEMS, true), next] }
  expect(() => keptWithin(heldOf(...full, ...crowded), moved)).toThrow(TOO_MANY_ITEMS)
  expect(overLimit(heldOf(...full, next))).toBe(TOO_MANY_ITEMS)
  expect(() => keptWithin(heldOf(...full, next), { items: [row('home', 1, true)] })).not.toThrow()
})
