import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { elapse } from './settle'

vi.mock('../../src/lib/platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../src/lib/platform/src/api')>()),
  isDesktop: true,
  platform: () => 'macos',
}))
const { holdToQuit, holding } = await import('../../src/lib/quitting/src/api')

test('a short press of Cmd+Q says to hold it, and the words go again', async () => {
  vi.useFakeTimers()
  await holdToQuit()
  flushSync()
  expect(document.body.textContent).toContain('Hold ⌘Q to quit')
  await elapse(1_000)
  expect(holding.shown).toBe(true)
  await elapse(1_000)
  expect(holding.shown).toBe(false)
  vi.useRealTimers()
})
