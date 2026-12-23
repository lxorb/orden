import { expect, test } from 'vitest'
import { PASS_ERASED } from '../src/erase'
import { NO_SUCH_ITEM, NO_SUCH_VAULT, ROTATED, STALE } from '../src/refusals'

test('erasing an account moves the sequence first, and every step after it is bound to that account', () => {
  const [first, ...rest] = PASS_ERASED
  expect(first?.[0]).toBe('pass_seq')
  for (const [table, sql] of rest) expect(sql, table).toMatch(/\?1|\?2|pass_vaults where/)
})
test('refusals are the words the client matches on', () => {
  expect([STALE, ROTATED, NO_SUCH_VAULT, NO_SUCH_ITEM]).toEqual([
    'stale',
    'the vault has a newer key',
    'no such vault',
    'no such item',
  ])
})
