import { describe, expect, test, vi } from 'vitest'

let heard: ((event: { payload: unknown }) => void) | null = null
vi.mock('@tauri-apps/api/event', () => ({
  listen: (_: string, on: (event: { payload: unknown }) => void) => {
    heard = on
    return Promise.resolve(() => (heard = null))
  },
}))
vi.mock('../../../platform/src/api', async (actual) => ({
  ...(await actual<typeof import('../../../platform/src/api')>()),
  isDesktop: true,
}))
const { crateAnswers } = await import('./approvals')

describe('a question the crate asks', () => {
  test('is heard by the chat that raised it alone, and by none where the crate names none', async () => {
    const asked: unknown[] = []
    await crateAnswers.asked({ agent: 'orden-cc', thread: 'thread-b' }, (one) => asked.push(one))
    const said = { id: 'q1', verb: 'read_note', category: 'writing', summary: 'Copy Gym.md' }
    const mine = { ...said, agent: 'orden-cc', thread: 'thread-b' }
    for (const approval of [mine, { ...mine, thread: 'thread-a' }, { ...mine, thread: null }, { ...mine, agent: 'x' }])
      heard?.({ payload: { kind: 'asked', approval } })
    expect(asked).toEqual([said])
  })
})
