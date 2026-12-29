import { describe, expect, test, vi } from 'vitest'

let heard: ((said: unknown) => void) | null = null
vi.mock('../../../windows/src/api', () => ({
  hearHere: (_: string, on: (said: unknown) => void) => {
    heard = on
    return Promise.resolve(() => (heard = null))
  },
}))
vi.mock('../../../platform/src/api', () => ({
  isDesktop: true,
}))
const { hearAgents } = await import('../../../automation/src/api')
const { crateAnswers } = await import('./approvals')

describe('a question the crate asks', () => {
  test('is answered for the chat though the answer came before the chat waited for it', async () => {
    const never = new AbortController().signal
    const chat = { agent: 'orden-cc', thread: 'thread-b' }
    const answered = (approval: object) => heard?.({ kind: 'answered', approval })
    const end = await hearAgents(() => undefined)
    answered({ ...chat, id: 'q2', answer: 'allowed' })
    expect(await crateAnswers.answered('q2', never)).toBe(true)
    expect(await crateAnswers.answered('q2', never)).toBe(true)
    const waiting = crateAnswers.answered('q3', never)
    answered({ ...chat, id: 'q3', answer: 'denied' })
    expect(await waiting).toBe(false)
    end()
    const over = new AbortController()
    answered({ ...chat, id: 'q4', answer: 'allowed' })
    const late = [crateAnswers.answered('q2', over.signal), crateAnswers.answered('q4', over.signal)]
    over.abort()
    expect(await Promise.all(late)).toEqual([false, false])
  })
})
