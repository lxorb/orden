import { expect, test } from 'vitest'
import { FIRST_MODE, MODES, modeIn, modeOfGrant, nextMode, noMoreThan } from './modes'

test('a mode asked for is never more than the one held', () => {
  const allowed = MODES.map((held) => MODES.filter((asked) => noMoreThan(asked, held)).join(' '))
  expect(allowed).toEqual(['approve', 'approve auto', 'approve auto full'])
})
test('the words older threads and notes wrote still read, a plan as the first mode, and nothing else does', () => {
  expect(['ask', 'plan', 'agent', 'auto', 'bypassPermissions', 3].map(modeIn)).toEqual([
    'approve',
    'approve',
    'full',
    'auto',
    null,
    null,
  ])
})
test('Shift+Tab goes between Approve and Auto, never into Full permissions', () => {
  expect(FIRST_MODE).toBe('approve')
  expect(MODES.map(nextMode)).toEqual(['auto', 'approve', 'approve'])
})
test('a grant that asks for confirmation acts only on approval', () => {
  expect((['confirm', 'unsupervised', 'autonomous'] as const).map(modeOfGrant)).toEqual(['approve', 'auto', 'full'])
})
