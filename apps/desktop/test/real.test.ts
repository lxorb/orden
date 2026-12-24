import { expect, test, vi } from 'vitest'

vi.mock('./signed-in', () => ({ signedIn: 'mocked' }))
test('a module two callers load at once is the mocked one for both', async () => {
  const both = await Promise.all([import('./signed-in'), import('./signed-in')])
  expect(both.map(({ signedIn }) => signedIn)).toEqual(['mocked', 'mocked'])
})
