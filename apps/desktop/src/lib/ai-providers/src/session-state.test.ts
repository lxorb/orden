import { expect, test } from 'vitest'
import type { Stop, ThreadHead } from './chat/types'
import { askingUnder, beside, next, ordered, type SessionEvent, type SessionState, statesOf } from './session-state'

const end = (stop: Stop, busy = false): SessionEvent => ({ type: 'end', stop, busy })
test.each<[SessionState, SessionEvent, SessionState]>([
  ['archived', { type: 'start' }, 'running'],
  ['running', { type: 'ask' }, 'needs-input'],
  ['done', { type: 'ask' }, 'done'],
  ['needs-input', { type: 'answered' }, 'running'],
  ['done', { type: 'answered' }, 'done'],
  ['running', end('end'), 'done'],
  ['running', end('end', true), 'waiting'],
  ['running', end('stopped'), 'interrupted'],
  ['running', end('max_tokens'), 'interrupted'],
  ['running', end('error'), 'error'],
  ['running', end('refusal'), 'error'],
  ['archived', end('end'), 'archived'],
  ['done', { type: 'wait' }, 'waiting'],
  ['needs-input', { type: 'wait' }, 'needs-input'],
  ['waiting', { type: 'idle' }, 'done'],
  ['waiting', { type: 'relaunch' }, 'interrupted'],
  ['needs-input', { type: 'relaunch' }, 'interrupted'],
  ['error', { type: 'relaunch' }, 'error'],
  ['error', { type: 'archive' }, 'archived'],
  ['archived', { type: 'unarchive' }, 'done'],
])('a chat that is %s and hears %j is %s', (state, event, then) => {
  expect(next(state, event)).toBe(then)
})
const head = (id: string, more: Partial<ThreadHead> = {}): ThreadHead => ({
  id,
  title: id,
  provider: 'p',
  model: 'm',
  updated: 0,
  words: '',
  ...more,
})
test('chats are listed pinned, then what wants the reader, then newest, then unread, and never archived', () => {
  const heads = [
    head('failed', { state: 'error', updated: 5 }),
    head('read', { state: 'done', updated: 6 }),
    head('unread', { updated: 6 }),
    head('pinned', { state: 'done', pinned: 1, updated: 1 }),
    head('asks', { state: 'needs-input', updated: 2 }),
    head('new', { state: 'running', updated: 9 }),
    head('gone', { state: 'needs-input', archived: true }),
  ]
  const listed = ordered(heads, statesOf(heads), new Set(['unread', 'failed'])).map((one) => one.id)
  expect(listed).toEqual(['pinned', 'asks', 'new', 'unread', 'read', 'failed'])
})
test('a helper that waits for the reader, at any depth, puts its chat on them', () => {
  const heads = [
    head('top', { state: 'running' }),
    head('mid', { state: 'running', parent: 'top' }),
    head('low', { state: 'needs-input', parent: 'mid' }),
    head('calm', { state: 'done' }),
    head('failed', { state: 'error', parent: 'calm' }),
    head('a', { state: 'needs-input', parent: 'b' }),
    head('b', { state: 'running', parent: 'a' }),
  ]
  const states = statesOf(heads)
  expect([states.get('top'), states.get('mid'), states.get('calm')]).toEqual(['needs-input', 'running', 'done'])
  const under = (id: string) => askingUnder(heads, states, id).join()
  expect([under('mid'), under('low'), under('calm')]).toEqual(['low', '', ''])
  expect(under('top')).toBe('low')
})
test('the chat beside is the next or the one before, round from the last to the first', () => {
  const list = [head('a'), head('b'), head('c')]
  expect([beside(list, 'a', 1)?.id, beside(list, 'a', -1)?.id, beside(list, 'c', 1)?.id]).toEqual(['b', 'c', 'a'])
  expect(beside([head('a')], 'a', 1)).toBeNull()
})
