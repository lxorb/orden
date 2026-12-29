import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Ask } from '../../../agent-protocol/src/api'
import { shortcuts } from '../../../shortcuts/src/api'
import { agentMarks } from '../../../workspace/src/api'
import { answerByKeys, latestAsked } from './asked-keys'

const ask = (id: string, thread: string, more: Partial<Ask> = {}): Ask => ({ id, thread, summary: 'Edit', ...more })
const asks = [
  ask('q1', 't'),
  ask('q2', 't'),
  ask('ask_1', 't', { question: { words: '', options: [] } }),
  ask('q3', 'other'),
]
beforeEach(() => (agentMarks.asks = asks))
afterEach(() => {
  shortcuts.reset('ai.approve')
  shortcuts.reset('ai.deny')
})
function pressed(key: string, altKey = true, repeat = false) {
  return new KeyboardEvent('keydown', { key, altKey, repeat, cancelable: true, bubbles: true })
}
describe('the keys that answer what the AI asks (#2427)', () => {
  test('answer the newest question still waiting, Approve with one and Deny with the other, and pass a question of the reader by', () => {
    shortcuts.set('ai.approve', 'Alt-j')
    shortcuts.set('ai.deny', 'Alt-k')
    expect(latestAsked('t')).toBe('q2')
    const answered: [string, boolean][] = []
    const answer = (id: string, allow: boolean) => answered.push([id, allow])
    const approve = pressed('j')
    expect(answerByKeys(approve, 't', answer)).toBe(true)
    expect(approve.defaultPrevented).toBe(true)
    expect(answerByKeys(pressed('k'), 't', answer)).toBe(true)
    expect(answered).toEqual([
      ['q2', true],
      ['q2', false],
    ])
  })
  test('a held key answers once: its repeats answer nothing and never reach the field, even once nothing waits (lxorb/orden-issues#2168)', () => {
    shortcuts.set('ai.approve', 'Alt-j')
    const answer = vi.fn()
    const first = pressed('j')
    expect(answerByKeys(first, 't', answer)).toBe(true)
    for (const still of [asks, []]) {
      agentMarks.asks = still
      const held = pressed('j', true, true)
      expect(answerByKeys(held, 't', answer)).toBe(true)
      expect(held.defaultPrevented).toBe(true)
    }
    expect(answer.mock.calls).toEqual([['q2', true]])
  })
  test('let the key through when nothing waits for an answer', () => {
    shortcuts.set('ai.approve', 'Alt-j')
    const answer = vi.fn()
    const event = pressed('j')
    expect(answerByKeys(event, 'silent', answer)).toBe(false)
    expect(event.defaultPrevented).toBe(false)
    expect(answer).not.toHaveBeenCalled()
    expect(answerByKeys(pressed('x'), 't', answer)).toBe(false)
  })
})
