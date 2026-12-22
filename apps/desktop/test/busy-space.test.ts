import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { BUSY } from '@orden/contracts'
import { expect, test } from 'vitest'
import { TURN_HUNG_AFTER } from '../src/lib/platform/src/api'

const TREES = readFileSync(fileURLToPath(new URL('../src-tauri/crates/base/src/trees.rs', import.meta.url)), 'utf8')
test('the page knows the words the app says for a space that is busy', () => {
  expect(/const BUSY: &str =\s*"([^"]*)"/.exec(TREES)?.[1]).toBe(BUSY)
})
test('a write that makes its folder first is refused by a busy space before the page gives it up', () => {
  const wait = Number(/const WAIT: Duration = Duration::from_secs\((\d+)\)/.exec(TREES)?.[1]) * 1_000
  expect(2 * wait).toBeLessThan(TURN_HUNG_AFTER)
})
