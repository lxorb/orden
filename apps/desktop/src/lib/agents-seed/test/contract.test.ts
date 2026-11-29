import { describe, expect, test } from 'vitest'

const { AGENTS_SEED, isUntouchedAgents } = await import('../src/api')
describe('the AGENTS.md older versions started a space with', () => {
  test('asks to be written to in the notes own style and before anything is deleted', () => {
    expect(AGENTS_SEED.startsWith('# AGENTS\n')).toBe(true)
    expect(AGENTS_SEED).toContain('ask before deleting')
  })
  test('is untouched only word for word and under its own name', () => {
    expect(isUntouchedAgents('/spaces/Journal/AGENTS.md', AGENTS_SEED)).toBe(true)
    expect(isUntouchedAgents('C:\\spaces\\Journal\\AGENTS.md', AGENTS_SEED)).toBe(true)
    expect(isUntouchedAgents('/spaces/Journal/AGENTS.md', `${AGENTS_SEED}- tea\n`)).toBe(false)
    expect(isUntouchedAgents('/spaces/Journal/Other.md', AGENTS_SEED)).toBe(false)
  })
})
