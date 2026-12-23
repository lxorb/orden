import type { Event, Kept, Message } from '@orden/chats'
import { describe, expect, test } from 'vitest'
import { isMain, type OutboxRow } from './cache'
import { overlay } from './overlay'
import { messageOf } from './test-account'

const CHAT = `c_${'b'.repeat(32)}`
function placed(id: string, seq: number, extra: Partial<Message> = {}): Kept {
  return {
    upto: seq,
    message: messageOf(seq, { id, body: `words ${id}`, ...extra }),
  }
}
function row(event: Event, refused: OutboxRow['refused'] = null): OutboxRow {
  return { id: event.id, chat: CHAT, event, madeAt: 99_000, tries: 0, refused }
}
describe('the outbox drawn over the window', () => {
  test('an edit and a reaction are drawn over a placed message', () => {
    const { messages } = overlay(
      [placed('m1', 1)],
      [
        row({ kind: 'edit', id: 'e1', target: 'm1', body: 'better words' }),
        row({ kind: 'react', id: 'e2', target: 'm1', emoji: '👍', on: true }),
      ],
      'user:ana',
      isMain,
    )
    expect(messages[0]).toMatchObject({
      body: 'better words',
      reactions: { '👍': ['user:ana'] },
      sending: true,
    })
  })
  test('a refused edit leaves the words as placed, marked', () => {
    const { messages } = overlay(
      [placed('m1', 1)],
      [row({ kind: 'edit', id: 'e1', target: 'm1', body: 'nope' }, 'role')],
      'user:ana',
      isMain,
    )
    expect(messages[0]).toMatchObject({ body: 'words m1', sending: false, refused: 'role' })
  })
  test('a reply waiting counts under its message, and is drawn in its replies only', () => {
    const reply = row({ kind: 'post', id: 'e1', message: 'r1', body: 'yes', parent: 'm1' })
    const chat = overlay([placed('m1', 1)], [reply], 'user:ana', isMain)
    expect(chat.messages[0]?.replies).toBe(1)
    expect(chat.pending).toEqual([])
    const replies = overlay([], [reply], 'user:ana', (one) => one.parent === 'm1')
    expect(replies.pending.map((one) => one.id)).toEqual(['r1'])
  })
  test('a refused post stays drawn, marked, with its words', () => {
    const { pending } = overlay(
      [],
      [row({ kind: 'post', id: 'e1', message: 'm9', body: 'kept' }, 'rate')],
      'user:ana',
      isMain,
    )
    expect(pending[0]).toMatchObject({ body: 'kept', refused: 'rate', sending: false })
  })
  test('refused words whose message is not there stand as a line of their own (lxorb/orden-issues#2178)', () => {
    const { messages, pending } = overlay(
      [placed('m1', 1, { deleted: true })],
      [
        row({ kind: 'edit', id: 'e1', target: 'm1', body: 'mended' }, 'gone'),
        row({ kind: 'post', id: 'e2', message: 'm2', body: 'answer', parent: 'lost' }, 'gone'),
        row({ kind: 'meta', id: 'e3', topic: 'Plans' }, 'role'),
        row({ kind: 'react', id: 'e4', target: 'lost', emoji: '👍', on: true }, 'gone'),
      ],
      'user:ana',
      isMain,
    )
    expect(messages.map((one) => one.refused)).toEqual([null])
    expect(pending.map((one) => [one.id, one.body, one.refused])).toEqual([
      ['e1', 'mended', 'gone'],
      ['m2', 'answer', 'gone'],
      ['e3', 'Plans', 'role'],
    ])
  })
})
