import type { Message, Who } from '@orden/chats'
import type { ChatRow } from '@orden/chats/wire'
import type { Remote } from './engine'
import { MemoryChat } from './memory-chat'

export const CHAT = `c_${'a'.repeat(32)}`
export const messageOf = (seq: number, more: Partial<Message> = {}): Message => ({
  id: `m${seq}`,
  seq,
  at: seq * 1000,
  author: 'user:ana',
  body: `words ${seq}`,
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
export const chatRow = (id: string, more: Partial<ChatRow> = {}): ChatRow => ({
  id,
  space: 'space',
  role: 'write',
  members: 3,
  lastSeq: 0,
  lastAt: null,
  lastBy: null,
  readSeq: 0,
  mentions: 0,
  notify: null,
  mutedUntil: null,
  meta: { topic: '', posting: 'writers', slowmode: 0 },
  ...more,
})
export function random(seed: number): () => number {
  let state = seed >>> 0 || 1
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return (state >>> 0) / 2 ** 32
  }
}
export class Account extends MemoryChat {
  row: Partial<ChatRow> = {}
  refusesRow: boolean | null = false
  listed = true
  blocked: Who[] = []
  constructor() {
    let clock = 1_000_000
    super(() => (clock += 1000), { events: 7, messages: 5 })
  }
  remote(who: Who, online: () => boolean): Remote {
    const head = () => {
      const last = this.log.at(-1)
      return chatRow(CHAT, { ...this.row, lastSeq: this.head, lastAt: last?.at ?? null, lastBy: last?.author ?? null })
    }
    const reach = <T>(answer: () => T): Promise<T | null> => Promise.resolve(online() ? answer() : null)
    return {
      list: () => reach(() => ({ chats: this.listed ? [head()] : [], blocked: this.blocked })),
      events: (_chat, after) => reach(() => this.eventsAfter(after, this.blocked)),
      state: (_chat, before) => reach(() => this.stateBefore(before, this.blocked)),
      post: (_chat, events) =>
        reach(() => (this.listed ? { results: events.map((event) => this.place(who, event)) } : 'gone')),
      row: (_chat, change) =>
        reach(() => {
          if (this.refusesRow === false) this.row = { ...this.row, ...change }
          return this.refusesRow === null ? null : !this.refusesRow
        }),
    }
  }
}
