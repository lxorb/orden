import { describe, expect, test } from 'vitest'
import { everything, hiddenEvent, seenBy } from './hidden'
import type { Logged, Message, Who } from './types'

const messageOf = (seq: number, more: Partial<Message> = {}): Message => ({
  id: `m${String(seq)}`,
  seq,
  at: seq * 1000,
  author: 'user:ana',
  body: `words ${String(seq)}`,
  alsoToChat: false,
  files: [],
  mentions: [],
  reactions: {},
  pinned: false,
  history: [],
  deleted: false,
  replies: 0,
  ...more,
})

const BEN: Who = 'user:ben'
const seen = seenBy((who) => who === BEN)
describe('what somebody who blocked a person sees', () => {
  test('is none of that person’s messages', () => {
    expect(seen(messageOf(1, { author: BEN }))).toBeNull()
    expect(seen(messageOf(2, { author: BEN, parent: 'm1' }))).toBeNull()
  })
  test('is everybody else’s messages as they are, the same object when nothing of that person is on them', () => {
    const plain = messageOf(1, { reactions: { '👍': ['user:ana'] } })
    expect(seen(plain)).toBe(plain)
    expect(everything(plain)).toBe(plain)
  })
  test('is a message without that person’s reactions, and without a reaction only they gave', () => {
    const reacted = messageOf(1, { reactions: { '👍': ['user:ana', BEN], '🎉': [BEN] } })
    expect(seen(reacted)?.reactions).toEqual({ '👍': ['user:ana'] })
    expect(reacted.reactions).toEqual({ '👍': ['user:ana', BEN], '🎉': [BEN] })
  })
  test('is a poll without that person’s vote', () => {
    const poll = { question: 'When?', answers: ['Mon', 'Tue'], several: false, votes: { 'user:ana': [0], [BEN]: [1] } }
    expect(seen(messageOf(1, { poll }))?.poll?.votes).toEqual({ 'user:ana': [0] })
  })
})
describe('what of a blocked person’s doings is kept from the blocker', () => {
  const hides = (who: Who) => who === BEN
  const placed = { seq: 9, at: 9000, author: BEN }
  test('is what they wrote, changed, reacted and voted', () => {
    const theirs: Logged[] = [
      { kind: 'post', id: 'e1', message: 'm1', body: 'hi', ...placed },
      { kind: 'edit', id: 'e2', target: 'm1', body: 'hey', ...placed },
      { kind: 'react', id: 'e3', target: 'm0', emoji: '👍', on: true, ...placed },
      { kind: 'vote', id: 'e4', target: 'm0', answers: [0], ...placed },
    ]
    expect(theirs.filter((one) => hiddenEvent(one, hides))).toEqual(theirs)
  })
  test('is not what keeps the chat the same for everybody: a topic, a pin or a message taken away', () => {
    const shared: Logged[] = [
      { kind: 'meta', id: 'e1', topic: 'Plans', ...placed },
      { kind: 'pin', id: 'e2', target: 'm0', on: true, ...placed },
      { kind: 'delete', id: 'e3', target: 'm0', ...placed },
    ]
    expect(shared.filter((one) => hiddenEvent(one, hides))).toEqual([])
  })
  test('is nothing of anybody else', () => {
    expect(
      hiddenEvent({ kind: 'post', id: 'e1', message: 'm1', body: 'hi', seq: 1, at: 1, author: 'user:ana' }, hides),
    ).toBe(false)
  })
})
