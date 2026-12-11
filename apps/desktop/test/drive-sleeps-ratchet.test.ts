import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no drive, drive script or workflow waits for a time more often than its baseline', async () => {
  expect(explain('drive-sleeps', await held('drive-sleeps'))).toBe('')
})
