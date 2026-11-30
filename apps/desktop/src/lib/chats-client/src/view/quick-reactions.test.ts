import { beforeEach, expect, test, vi } from 'vitest'

const held = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => held.get(key) ?? null,
  setItem: (key: string, value: string) => held.set(key, value),
  removeItem: (key: string) => held.delete(key),
  clear: () => held.clear(),
})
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
