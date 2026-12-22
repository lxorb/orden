import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no more Rust files read and write JSON by themselves than the baseline: orden_base::kept::Kept does it', async () => {
  expect(explain('json-files', await held('json-files'))).toBe('')
})
