import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no test file sets or moves a timer more often than its baseline', async () => {
  expect(explain('test-waits', await held('test-waits'))).toBe('')
})
