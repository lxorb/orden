import { expect, test } from 'vitest'
import { FIRST_MODE, MODES, modeIn, modeOfGrant, nextMode, noMoreThan } from './modes'

test('a mode asked for is never more than the one held', () => {
  const allowed = MODES.map((held) => MODES.filter((asked) => noMoreThan(asked, held)).join(' '))
  expect(Object.fromEntries(MODES.map((held, at) => [held, allowed[at]]))).toEqual({
    approve: 'approve',
    auto: 'approve auto plan',
    full: 'approve auto full plan',
    plan: 'plan',
  })
})
test('the words older threads and notes wrote still read, and nothing else does', () => {
  expect(['ask', 'agent', 'auto', 'bypassPermissions', 3].map(modeIn)).toEqual(['approve', 'full', 'auto', null, null])
})
test('Shift+Tab goes through Approve, Auto and Plan, never into Full permissions', () => {
  expect(FIRST_MODE).toBe('approve')
  expect((['approve', 'auto', 'plan', 'full'] as const).map(nextMode)).toEqual(['auto', 'plan', 'approve', 'plan'])
})
test('a grant that asks for confirmation acts only on approval', () => {
  expect((['confirm', 'unsupervised', 'autonomous'] as const).map(modeOfGrant)).toEqual(['approve', 'auto', 'full'])
})
