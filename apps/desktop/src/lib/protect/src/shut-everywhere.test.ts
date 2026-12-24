import { expect, test, vi } from 'vitest'
import '../test/storage'

const { unlocks } = await import('./unlocked.svelte')
vi.resetModules()
const { unlocks: other } = await import('./unlocked.svelte')
const lock = (key: string) => ({ root: '/space', key, way: 'password' }) as const
test('a note locked by hand is locked in every window, and the others there ask again', async () => {
  for (const one of [unlocks, other]) one.unlock([lock('Diary.md'), lock('Plans.md')])
  unlocks.close([lock('Diary.md')])
  await vi.waitFor(() => expect(other.has(lock('Diary.md'))).toBe(false))
  expect(other.has(lock('Plans.md'))).toBe(true)
  expect(other.stillProven([lock('Taxes.md')])).toBe(false)
})
