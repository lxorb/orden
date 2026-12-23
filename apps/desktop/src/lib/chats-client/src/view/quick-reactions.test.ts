import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/disk'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const { quickReactions } = await import('./quick-reactions.svelte')
test('the reactions somebody uses most come first, and the newest use outweighs an old habit in time', () => {
  for (let at = 0; at < 3; at++) quickReactions.reacted('🎉')
  quickReactions.reacted('👀')
  expect(quickReactions.first(3)).toEqual(['🎉', '👀', '👍'])
  for (let at = 0; at < 12; at++) quickReactions.reacted('🙏')
  expect(quickReactions.first(2)).toEqual(['🙏', '🎉'])
  expect(held.get('orden:chat-reactions:by')).toContain('🙏')
})
