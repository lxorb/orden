import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('Rust takes a lock through orden_base::Held and replaces a file through orden_base::carry::replace, nowhere else (lxorb/orden-issues#2452)', async () => {
  expect(explain('raw-locks', await held('raw-locks'))).toBe('')
})
