import { afterEach, expect, test } from 'vitest'
import { unsynced } from './unsynced.svelte'

afterEach(() => unsynced.dismiss())
test('names each file that is not syncing once, and starts over once dismissed', () => {
  unsynced.show('a.md')
  unsynced.show('a.md')
  unsynced.show('b.png')
  expect(unsynced.now).toEqual(['a.md', 'b.png'])
  unsynced.dismiss()
  expect(unsynced.now).toBeNull()
  unsynced.show('c.md')
  expect(unsynced.now).toEqual(['c.md'])
})
