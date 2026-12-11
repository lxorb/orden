import {
  apply,
  chatState,
  type Event,
  judged,
  type Logged,
  type Message,
  type Post,
  samePost,
  type Who,
} from '@orden/chats'
import { hiddenEvent } from '@orden/chats/hidden'
import type { ChatRow, EventsPage, Result, StatePage } from '@orden/chats/wire'
import type { Remote } from './engine'
import { keepsRow } from './fold'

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
export class Account {
  readonly log: Logged[] = []
  private clock = 1_000_000
  private readonly withdrawn = new Set<string>()
  state(hides: (who: Who) => boolean = () => false): Map<string, Message> {
    const state = chatState()
    for (const event of this.log) if (!hiddenEvent(event, hides)) apply(state, event)
    return state.messages
  }
  head(): number {
    return this.log.at(-1)?.seq ?? 0
  }
  place(who: Who, event: Event): Result {
    const had = this.log.find((one) => one.id === event.id)
    if (had) return { id: event.id, seq: had.seq, at: had.at }
    const messages = this.state()
    const target = 'target' in event ? (messages.get(event.target) ?? null) : null
    const post = event.kind === 'schedule' ? event.post : event.kind === 'post' ? event : null
    const named = post?.message ?? ('target' in event ? event.target : null)
    const judgedAs = judged(
      { who, role: 'write' },
      event,
      target,
      'writers',
      named !== null &&
        (this.withdrawn.has(`${named} ${who}`) ||
          this.log.some((one) => one.kind === 'delete' && one.target === named && one.author === who)),
    )
    if (judgedAs === 'withdraw' && event.kind === 'delete') this.withdrawn.add(`${event.target} ${who}`)
    if (judgedAs === 'withdraw' || judgedAs === 'withdrawn') return { id: event.id, seq: 0, at: this.clock }
    if (judgedAs) return { id: event.id, refused: judgedAs }
    if (event.kind === 'post') {
      const placed = this.log.find((one): one is Logged & Post => one.kind === 'post' && one.message === event.message)
      if (placed) {
        return placed.author === who && samePost(placed, event)
          ? { id: event.id, seq: 0, at: this.clock }
          : { id: event.id, refused: 'invalid' }
      }
      if (event.parent && messages.get(event.parent)?.deleted !== false) {
        return { id: event.id, refused: 'gone' }
      }
    }
    this.clock += 1000
    const logged: Logged = { ...event, seq: this.head() + 1, at: this.clock, author: who }
    this.log.push(logged)
    return { id: event.id, seq: logged.seq, at: logged.at }
  }
  remote(who: Who, online: () => boolean, hides: (who: Who) => boolean = () => false): Remote {
    const head = () =>
      chatRow(CHAT, {
        lastSeq: this.head(),
        lastAt: this.log.at(-1)?.at ?? null,
        lastBy: this.log.at(-1)?.author ?? null,
      })
    const reach = <T>(answer: () => T): Promise<T | null> => Promise.resolve(online() ? answer() : null)
    return {
      list: () => reach(() => ({ chats: [head()] })),
      events: (_chat, after) =>
        reach((): EventsPage => {
          const events = this.log.filter((one) => one.seq > after)
          const page = events.slice(0, 7)
          const upto = page.at(-1)?.seq
          const shown = page.filter((one) => !hiddenEvent(one, hides))
          return { events: shown, more: events.length > 7, ...(upto === undefined ? {} : { upto }) }
        }),
      state: (_chat, before) =>
        reach((): StatePage => {
          const all = [...this.state(hides).values()]
            .filter((one) => keepsRow(one) && one.seq < (before ?? Infinity))
            .sort((a, b) => b.seq - a.seq)
          const page = all.slice(0, 5)
          return {
            messages: page,
            meta: { topic: '', posting: 'writers', slowmode: 0 },
            seq: this.head(),
            next: all.length > 5 ? (page.at(-1)?.seq ?? null) : null,
          }
        }),
      post: (_chat, events) => reach(() => ({ results: events.map((event) => this.place(who, event)) })),
      read: () => reach(() => true).then(Boolean),
    }
  }
}
