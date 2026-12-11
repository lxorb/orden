import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'

test('no Rust file in src-tauri sleeps more often than its baseline', async () => {
  expect(explain('rust-sleeps', await held('rust-sleeps'))).toBe('')
})
