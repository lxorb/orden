import {
  apply,
  chatState,
  type Event,
  judged,
  type Logged,
  type Message,
  type Post,
  type Role,
  samePost,
  type Who,
} from '@orden/chats'
import { hiddenEvent } from '@orden/chats/hidden'
import type { EventsPage, Result, StatePage } from '@orden/chats/wire'
import { keepsRow } from './fold'
import type { Scheduled } from './shapes'

type Hides = readonly Who[]
const nobody: Hides = []
export class MemoryChat {
  readonly log: Logged[] = []
  readonly scheduled = new Map<string, Scheduled>()
  private readonly whole = chatState()
  private readonly placed = new Map<string, Logged>()
  private readonly posts = new Map<string, Logged & Post>()
  private readonly withdrawn = new Set<string>()
  constructor(
    private readonly now: () => number,
    private readonly page = { events: 500, messages: 100 },
  ) {}
  get head(): number {
    return this.log.length
  }
  get meta() {
    return { ...this.whole.meta }
  }
  messages(hides: Hides = nobody): ReadonlyMap<string, Message> {
    let state = this.whole
    if (hides.length) {
      state = chatState()
      for (const event of this.log) if (!hiddenEvent(event, (who) => hides.includes(who))) apply(state, event)
    }
    return new Map([...state.rows].map(([id, { message }]) => [id, message]))
  }
  place(who: Who, event: Event, role: Role = 'write'): Result {
    const { id } = event
    const had = this.placed.get(id)
    if (had) return { id, seq: had.seq, at: had.at }
    const at = this.now()
    if (event.kind === 'delete' && this.scheduled.delete(event.target)) return { id, seq: 0, at }
    const { rows, meta } = this.whole
    const target = 'target' in event ? (rows.get(event.target)?.message ?? null) : null
    const post = event.kind === 'schedule' ? event.post : event.kind === 'post' ? event : null
    const named = `${post?.message ?? ('target' in event ? event.target : '')} ${who}`
    const refused = judged({ who, role }, event, target, meta.posting, this.withdrawn.has(named))
    if (event.kind === 'delete' && (!refused || refused === 'withdraw')) this.withdrawn.add(named)
    if (refused === 'withdraw' || refused === 'withdrawn') return { id, seq: 0, at }
    if (refused) return { id, refused }
    if (event.kind === 'vote' && at > (target?.poll?.ends ?? Infinity)) return { id, refused: 'gone' }
    const before = post && this.posts.get(post.message)
    if (before) return before.author === who && samePost(before, post) ? { id, seq: 0, at } : { id, refused: 'invalid' }
    if (event.kind === 'schedule') {
      this.scheduled.set(event.post.message, { id, sendAt: event.sendAt, post: event.post })
      return { id, seq: 0, at: event.sendAt }
    }
    if (event.kind === 'post') {
      if (event.parent && rows.get(event.parent)?.message.deleted !== false) return { id, refused: 'gone' }
      this.scheduled.delete(event.message)
    }
    const logged: Logged = { ...event, seq: this.head + 1, at, author: who }
    this.log.push(logged)
    this.placed.set(id, logged)
    if (logged.kind === 'post') this.posts.set(logged.message, logged)
    apply(this.whole, logged)
    return { id, seq: logged.seq, at }
  }
  eventsAfter(after: number, hides: Hides = nobody): EventsPage {
    const page = this.log.slice(after, after + this.page.events)
    const upto = page.at(-1)?.seq
    return {
      events: page.filter((one) => !hiddenEvent(one, (who) => hides.includes(who))),
      hides: [...hides],
      more: this.head > after + page.length,
      ...(upto === undefined ? {} : { upto }),
    }
  }
  stateBefore(before = Infinity, hides: Hides = nobody): StatePage {
    const older = [...this.messages(hides).values()].filter((one) => keepsRow(one) && one.seq < before)
    const messages = older.slice(-this.page.messages).reverse()
    const next = older.length > messages.length ? (messages.at(-1)?.seq ?? null) : null
    return { messages, meta: this.meta, seq: this.head, next, hides: [...hides] }
  }
}
