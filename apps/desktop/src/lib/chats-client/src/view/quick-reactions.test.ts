import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/disk'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
const { FIRST_REACTIONS, quickReactions } = await import('./quick-reactions.svelte')
beforeEach(() => quickReactions.forget())
test('with nothing used yet, the quick reactions are the sensible first ones', () => {
  expect(quickReactions.first(3)).toEqual(FIRST_REACTIONS)
})
test('the reactions somebody uses most come first, and the newest use outweighs an old habit in time', () => {
  for (let at = 0; at < 3; at++) quickReactions.reacted('🎉')
  quickReactions.reacted('👀')
  expect(quickReactions.first(3)).toEqual(['🎉', '👀', '👍'])
  for (let at = 0; at < 12; at++) quickReactions.reacted('🙏')
  expect(quickReactions.first(2)).toEqual(['🙏', '🎉'])
  expect(JSON.parse(held.get('orden:chat-reactions') ?? '{}')).toHaveProperty('🙏')
})
