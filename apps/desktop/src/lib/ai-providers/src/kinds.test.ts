import { expect, test } from 'vitest'
import { keyed, makersOf, offeredKinds, roadsOf } from './kinds'

const roads = (desktop: boolean, claudeCode: boolean) => {
  const offered = offeredKinds(desktop, claudeCode)
  return Object.fromEntries(makersOf(offered).map((maker) => [maker, roadsOf(maker, offered).join(' ')]))
}
test('each maker is offered once, by every way this device has to it', () => {
  expect(roads(true, true)).toEqual({
    anthropic: 'claude-code anthropic',
    openai: 'chatgpt codex openai',
    google: 'gemini-cli gemini',
    compatible: 'compatible',
  })
  expect(roads(true, false).anthropic).toBe('anthropic')
  expect(roads(false, true)).toEqual({
    anthropic: 'anthropic',
    openai: 'openai',
    google: 'gemini',
    compatible: 'compatible',
  })
  expect(makersOf(offeredKinds(true, true).filter((one) => one !== 'compatible'))).not.toContain('compatible')
})
test('a key is asked of the ways that need one, and kept for a kind this version does not know', () => {
  const asks = offeredKinds(true, true).filter((kind) => keyed({ kind }))
  expect(asks.sort()).toEqual(['anthropic', 'compatible', 'gemini', 'openai'])
  expect(keyed({ kind: 'of-a-later-version' })).toBe(true)
})
