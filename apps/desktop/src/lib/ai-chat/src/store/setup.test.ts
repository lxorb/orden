import { expect, test, vi } from 'vitest'
import { newThread } from '../chat/threads'

const { engineOf, instructionsOf, instructionsSent } = await import('./setup')
const { instructionsKept } = await import('./standing.svelte')
test.each(['claude-code', 'codex', 'gemini-cli'] as const)(
  'a chat with an account of %s has its engine',
  async (kind) => {
    expect(await engineOf(kind)).toHaveProperty('send')
  },
)
test("sends nothing of a space's AGENTS.md or CLAUDE.md, the reader's own or a shared one", async () => {
  expect(await instructionsOf(newThread('own', 'p', 'm'))).toBe('')
  expect(await instructionsOf(newThread('team', 'p', 'm'))).toBe('')
})
test("sends the reader's standing instructions first, counts them, and nothing once they are cleared", async () => {
  localStorage.clear()
  try {
    instructionsKept.set('Keep explanations short and concise.')
    const thread = newThread('own', 'p', 'm')
    const sent = await instructionsOf(thread)
    expect(sent).toBe("The reader's standing instructions:\nKeep explanations short and concise.")
    expect(instructionsSent(thread.id)).toBe(sent)
    expect(localStorage.getItem('orden:ai-standing-instructions')).toBe('Keep explanations short and concise.')
    instructionsKept.set('Answer in German.')
    expect(await instructionsOf(thread)).toContain('Answer in German.')
    instructionsKept.set('   ')
    expect(instructionsKept.text).toBe('')
    expect(await instructionsOf(thread)).toBe('')
    expect(localStorage.getItem('orden:ai-standing-instructions')).toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})
