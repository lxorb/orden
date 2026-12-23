import { expect, test, vi } from 'vitest'
import { inkOf, inks } from '../../src/lib/glyphs/src/api'

vi.mock('../../src/lib/glyphs/src/ink', () => ({ inkIn: () => Promise.resolve('dark') }))
test("a private page's icon leaves nothing behind, and clearing the history forgets the rest", async () => {
  const kept = () => localStorage.getItem('orden:inks')
  inkOf('private', false)
  await vi.waitFor(() => expect(inkOf('private', false)).toBe('dark'))
  expect(kept()).toBeNull()
  inkOf('open')
  await vi.waitFor(() => expect(kept()).not.toBeNull())
  ;(await inks()).forgetInks()
  expect(kept()).toBeNull()
})
