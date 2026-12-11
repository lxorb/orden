import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no test file reaches past a module api more often than its baseline', async () => {
  expect(explain('tests-inside', await held('tests-inside'))).toBe('')
})
