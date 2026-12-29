import { expect, test } from 'vitest'
import type { ThreadHead } from './chat/types'
import { askingUnder, beside, ordered, stateAfter, statesOf } from './session-state'

test('what an answer ended with is where its chat stands', () => {
  const ended = (['end', 'stopped', 'max_tokens', 'error', 'refusal'] as const).map(stateAfter)
  expect(ended).toEqual(['done', 'interrupted', 'interrupted', 'error', 'error'])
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
    head('asks', { state: 'done', updated: 2 }),
    head('new', { state: 'running', updated: 9 }),
    head('gone', { state: 'needs-input', archived: true }),
  ]
  const listed = ordered(heads, statesOf(heads, ['asks']), new Set(['unread', 'failed'])).map((one) => one.id)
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
  const states = statesOf(heads, [])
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
test('a chat with an open question waits for the reader, also once its answer is over, but not when archived', () => {
  const heads = [head('top'), head('over', { state: 'done', parent: 'top' }), head('gone', { archived: true })]
  const states = statesOf(heads, ['over', 'gone'])
  expect(heads.map(({ id }) => states.get(id))).toEqual(['needs-input', 'needs-input', 'archived'])
  expect(statesOf(heads, []).get('over')).toBe('done')
})
