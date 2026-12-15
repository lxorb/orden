import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no to-do test reads the real clock more often than its baseline', async () => {
  expect(explain('real-clock', await held('real-clock'))).toBe('')
})
