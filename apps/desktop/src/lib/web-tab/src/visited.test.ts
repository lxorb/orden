import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { visited } = await import('./visited')
test("says what a page called itself, whatever the address's fragment", () => {
  visited.saw('c', 'https://svelte.dev/docs', 'Svelte docs')
  expect(visited.titleOf('https://svelte.dev/docs#intro')).toBe('Svelte docs')
  expect(visited.titleOf('https://svelte.dev/blog')).toBe('')
})
