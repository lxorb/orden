import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no file defers more than its baseline', async () => {
  expect(explain('deferrals', await held('deferrals'))).toBe('')
})
