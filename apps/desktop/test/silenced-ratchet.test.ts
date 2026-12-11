import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no file silences a check or skips a test more often than its baseline', async () => {
  expect(explain('silenced', await held('silenced'))).toBe('')
})
