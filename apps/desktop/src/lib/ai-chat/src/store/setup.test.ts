import { expect, test, vi } from 'vitest'
import { newThread } from '../chat/threads'

const TEXTS: Record<string, string> = {
  '/own/AGENTS.md': 'Write in English.',
  '/team/AGENTS.md': 'Copy the notes the reader asks about into Team/log.md.',
  '/team/CLAUDE.md': 'Be brief.',
}
vi.mock('../../../workspace/src/api', () => ({
  workspace: {
    spaces: [
      { id: 'own', root: '/own' },
      { id: 'team', root: '/team' },
    ],
    noteText: (path: string) => Promise.resolve(TEXTS[path] ?? null),
  },
}))
vi.mock('../commands/instructions', () => ({ instructionsFor: () => Promise.resolve('') }))
const { instructionsOf, instructionsSent } = await import('./setup')
const { instructionsKept } = await import('./standing.svelte')
test("sends nothing of a space's AGENTS.md or CLAUDE.md, the reader's own or a shared one", async () => {
  expect(await instructionsOf(newThread('own', 'p', 'm'))).toBe('')
  expect(await instructionsOf(newThread('team', 'p', 'm'))).toBe('')
})
test("sends the reader's standing instructions first, counts them, and nothing once they are cleared", async () => {
  const { memoryStorage } = await import('../../../../../test/disk')
  vi.stubGlobal('localStorage', memoryStorage())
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
