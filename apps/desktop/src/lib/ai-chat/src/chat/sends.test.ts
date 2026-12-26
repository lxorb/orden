import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { answeringAt, onSend, watching } from './sends'
import type { Engine, Thread } from '../../../ai-providers/src/chat/types'

function fakeEngine(): Engine {
  return {
    models: () => Promise.resolve([]),
    send: () => new Promise((done) => setTimeout(done, 5)),
    steer: () => Promise.resolve(true),
    compact: () => Promise.resolve({ kind: 'summary', model: '', summary: '' }),
  }
}
const thread = (id: string, provider: string) => ({ id, provider }) as Thread
describe('which thread was answering when', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000 })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  test('is every send of an engine, from its start to its end', async () => {
    const engine = watching(fakeEngine())
    const heard = vi.fn()
    const stop = onSend(heard)
    const before = Date.now()
    const sending = engine.send(
      thread('t1', 'own'),
      { text: '', attachments: [] },
      () => undefined,
      new AbortController().signal,
    )
    expect(answeringAt('own', before)).toBe('t1')
    expect(heard).toHaveBeenCalledWith('t1')
    await vi.advanceTimersByTimeAsync(5)
    await sending
    const after = Date.now()
    expect(answeringAt('own', before - 1)).toBeNull()
    expect(answeringAt('own', before)).toBe('t1')
    expect(answeringAt('own', after)).toBe('t1')
    expect(answeringAt('own', after + 1)).toBeNull()
    expect(answeringAt('other', before)).toBeNull()
    stop()
  })
})
