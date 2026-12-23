import type { Event, Logged, Message, Meta, Who } from '@orden/chats'
import { MOST_BEHIND } from '@orden/chats/limits'
import { type ChatList, type ChatPoke, eventOf, type EventsPage, type Results, type StatePage } from '@orden/chats/wire'
import { roomDelay } from '../../platform/src/api'
import type { CacheChange, CachedChat, ChatCache, OutboxRow } from './cache'
import { foldAll, type Kept, type Lookup, marksOf } from './fold'
import { postedIn } from './shapes'

export interface Remote {
  list(): Promise<ChatList | null>
  events(chat: string, after: number): Promise<EventsPage | null>
  state(chat: string, before?: number): Promise<StatePage | null>
  post(chat: string, events: readonly Event[]): Promise<Results | 'gone' | null>
  read(chat: string, seq: number, back: boolean): Promise<boolean>
}
export type Change =
  | { t: 'messages'; chat: string; kept: Kept[]; gone: string[]; arrived: Message[] }
  | { t: 'outbox'; chat: string }
  | { t: 'list' }
const BATCH = 50
const PAGES_A_TURN = 20
export class ChatEngine {
  readonly chats = new Map<string, CachedChat>()
  private outbox: OutboxRow[] = []
  private readonly placed = new Map<string, number>()
  private readonly lines = new Map<string, Promise<unknown>>()
  private readonly sending = new Set<string>()
  private readonly retries = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly tries = new Map<string, number>()
  private readonly listeners = new Set<(change: Change) => void>()
  private stopped = false
  constructor(
    private readonly cache: ChatCache,
    private readonly remote: Remote,
    private readonly me: () => Who | null,
    private readonly now: () => number = Date.now,
  ) {}
  async load(): Promise<void> {
    for (const chat of await this.cache.chats()) this.chats.set(chat.id, chat)
    this.outbox = await this.cache.outbox()
  }
  listen(listener: (change: Change) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  stop(): void {
    this.stopped = true
    for (const timer of this.retries.values()) clearTimeout(timer)
    this.retries.clear()
  }
  private say(change: Change): void {
    for (const listener of this.listeners) listener(change)
  }
  private line<T>(chat: string, work: () => Promise<T>): Promise<T> {
    const before = this.lines.get(chat) ?? Promise.resolve()
    const next = before.then(work, work)
    this.lines.set(
      chat,
      next.catch(() => undefined),
    )
    return next
  }
  private chatOf(id: string, space = ''): CachedChat {
    let chat = this.chats.get(id)
    if (!chat) {
      chat = { id, space, seq: 0, readSeq: 0, older: null, complete: false, row: null }
      this.chats.set(id, chat)
    }
    return chat
  }
  async refresh(): Promise<boolean> {
    if (this.halted()) return false
    const listed = await this.remote.list()
    if (!listed || this.stopped) return false
    const ids = new Set(listed.chats.map((row) => row.id))
    const changes: CacheChange[] = []
    for (const row of listed.chats) {
      const chat = this.chatOf(row.id, row.space)
      chat.space = row.space
      chat.row = row
      chat.readSeq = row.readSeq
      changes.push({ t: 'chat', chat: { ...chat } })
    }
    for (const id of [...this.chats.keys()]) {
      if (ids.has(id)) continue
      this.chats.delete(id)
      changes.push({ t: 'forget', chat: id })
      for (const row of this.outbox.filter((one) => one.chat === id && !one.refused)) {
        row.refused = 'gone'
        changes.push(markOf(row))
      }
    }
    await this.cache.write(changes)
    this.say({ t: 'list' })
    void this.catchUpAll()
    return true
  }
  async catchUpAll(): Promise<void> {
    for (const chat of [...this.chats.values()]) {
      if (this.stopped) return
      if ((chat.row?.lastSeq ?? 0) > chat.seq || (chat.seq === 0 && !chat.complete)) {
        await this.sync(chat.id).catch(() => undefined)
      }
    }
  }
  poked(poke: ChatPoke): void {
    const chat = this.chats.get(poke.chat)
    if (chat?.row && poke.seq > chat.row.lastSeq) {
      const mine = poke.by === this.me()
      chat.row = {
        ...chat.row,
        lastSeq: poke.seq,
        lastAt: poke.at,
        lastBy: poke.by,
        mentions: chat.row.mentions + (poke.mention && !mine ? 1 : 0),
        readSeq: mine ? Math.max(chat.row.readSeq, poke.seq) : chat.row.readSeq,
      }
      this.say({ t: 'list' })
    }
    if (chat) void this.sync(poke.chat).catch(() => this.refresh().catch(() => undefined))
    else void this.refresh()
  }
  sync(id: string): Promise<void> {
    return this.line(id, async () => {
      if (this.halted()) return
      const chat = this.chatOf(id)
      const head = chat.row?.lastSeq ?? 0
      if ((chat.seq === 0 && !chat.complete) || head - chat.seq > MOST_BEHIND) {
        if (!(await this.firstCopy(chat))) return
      }
      for (let pages = 0; pages < PAGES_A_TURN && !this.stopped; pages++) {
        const page = await this.remote.events(id, chat.seq)
        if (!page) return
        const was = chat.seq
        await this.folded(chat, page.events, page.upto)
        if (!page.more || chat.seq === was) return
      }
      void this.sync(id)
    })
  }
  heard(id: string, events: readonly Logged[]): Promise<void> {
    return this.line(id, async () => {
      const chat = this.chatOf(id)
      const first = events[0]
      if (!first) return
      if (first.seq > chat.seq + 1 || (chat.seq === 0 && !chat.complete)) {
        void this.sync(id)
        return
      }
      await this.folded(chat, events)
    })
  }
  async recopy(): Promise<void> {
    await Promise.all(
      [...this.chats.values()].map((chat) =>
        this.line(chat.id, () => {
          chat.seq = 0
          chat.older = null
          chat.complete = false
          return Promise.resolve()
        }),
      ),
    )
    await this.catchUpAll()
  }
  behind(id: string, seq: number): void {
    const chat = this.chatOf(id)
    if (chat.row) chat.row = { ...chat.row, lastSeq: Math.max(chat.row.lastSeq, seq) }
    void this.sync(id)
  }
  private async firstCopy(chat: CachedChat): Promise<boolean> {
    const page = await this.remote.state(chat.id)
    if (!page) return false
    const kept = keptOf(page, page.messages)
    chat.seq = page.seq
    chat.older = page.next
    chat.complete = page.next === null
    if (chat.row) chat.row = { ...chat.row, meta: page.meta }
    const draft = (await this.cache.drafts()).find((one) => one.chat === chat.id)
    if (this.halted()) return false
    await this.cache.write([
      { t: 'forget', chat: chat.id },
      { t: 'chat', chat: { ...chat } },
      ...kept.map((one): CacheChange => ({ t: 'message', chat: chat.id, kept: one })),
      ...(draft ? [{ t: 'draft', draft } as const] : []),
    ])
    this.settle(chat)
    this.say({ t: 'messages', chat: chat.id, kept, gone: [], arrived: [] })
    return true
  }
  fill(id: string): Promise<boolean> {
    return this.line(id, async () => {
      const chat = this.chatOf(id)
      if (this.halted() || chat.complete || (chat.seq === 0 && chat.older === null)) return false
      const page = await this.remote.state(id, chat.older ?? undefined)
      if (!page) return false
      const ids = page.messages.map((one) => one.id)
      const have = new Set((await this.cache.messages(id, ids)).map((one) => one.message.id))
      if (this.halted()) return false
      const fresh = page.messages.filter((one) => !have.has(one.id))
      const kept = keptOf(page, fresh)
      chat.older = page.next
      chat.complete = page.next === null
      await this.cache.write([
        { t: 'chat', chat: { ...chat } },
        ...kept.map((one): CacheChange => ({ t: 'message', chat: id, kept: one })),
      ])
      this.say({ t: 'messages', chat: id, kept, gone: [], arrived: [] })
      return true
    })
  }
  private async folded(chat: CachedChat, events: readonly Logged[], upto = 0): Promise<void> {
    const id = chat.id
    const lookup: Lookup = {
      get: async (one) => (await this.cache.messages(id, [one]))[0],
      newestReply: async (parent, except) => {
        const replies = await this.cache.window({ chat: id, parent, limit: 50 })
        return replies
          .map((one) => one.message)
          .filter((one) => !one.deleted && !except.has(one.id))
          .at(-1)
      },
    }
    const folded = await foldAll(events, lookup, chat.seq)
    const { kept, gone } = folded
    const seq = Math.max(folded.seq, upto)
    if (seq === chat.seq || this.halted()) return
    const me = this.me()
    const fresh = events.filter((one) => one.seq > chat.seq)
    for (const event of fresh) {
      if (event.kind === 'meta' && chat.row) chat.row = { ...chat.row, meta: metaWith(chat.row.meta, event) }
      if (event.author === me && chat.row) {
        chat.row = { ...chat.row, readSeq: Math.max(chat.row.readSeq, event.seq) }
      }
    }
    chat.seq = seq
    const last = fresh.at(-1)
    if (chat.row && last && seq > chat.row.lastSeq) {
      chat.row = {
        ...chat.row,
        lastSeq: seq,
        lastAt: last.at,
        lastBy: last.author,
      }
    }
    await this.cache.write([
      { t: 'chat', chat: { ...chat } },
      ...[...kept.values()].map((one): CacheChange => ({ t: 'message', chat: id, kept: one })),
      ...[...gone].map((one): CacheChange => ({ t: 'unmessage', chat: id, id: one })),
    ])
    const arrived = fresh.flatMap((event) => {
      if (event.kind !== 'post' || event.author === me) return []
      const message = kept.get(event.message)?.message
      return message ? [message] : []
    })
    this.settle(chat)
    this.say({ t: 'messages', chat: id, kept: [...kept.values()], gone: [...gone], arrived })
    this.say({ t: 'list' })
  }
  pending(chat: string): readonly OutboxRow[] {
    const held = this.chats.get(chat)?.seq ?? 0
    return this.outbox.filter((row) => row.chat === chat && !((this.placed.get(row.id) ?? Infinity) <= held))
  }
  async queue(chat: string, event: Event, draft?: string): Promise<void> {
    const checked = eventOf(event)
    if (!checked) throw new Error(`a ${event.kind} the account would not read`)
    const row: OutboxRow = {
      id: checked.id,
      chat,
      event: checked,
      madeAt: this.now(),
      tries: 0,
      refused: null,
    }
    await this.cache.write([{ t: 'queue', row }, ...(draft ? [{ t: 'undraft', chat: draft } as const] : [])])
    this.outbox.push(row)
    this.say({ t: 'outbox', chat })
    void this.flush(chat)
  }
  rowsAbout(chat: string, message: string): readonly OutboxRow[] {
    return this.pending(chat).filter(
      ({ event }) => postedIn(event) === message || ('target' in event && event.target === message),
    )
  }
  async takeBack(chat: string, event: Extract<Event, { kind: 'delete' }>): Promise<void> {
    const about = this.rowsAbout(chat, event.target)
    if (about.some((row) => postedIn(row.event))) await this.drop(about.map((row) => row.id))
    await this.queue(chat, event)
  }
  async discard(chat: string, message: string): Promise<void> {
    const rows = this.rowsAbout(chat, message)
    const unsent = rows.some((row) => postedIn(row.event) && row.refused)
    await this.drop(rows.filter((row) => unsent || row.refused).map((row) => row.id))
  }
  async drop(ids: readonly string[]): Promise<void> {
    if (this.halted()) return
    const gone = new Set(ids)
    for (const id of ids) this.placed.delete(id)
    const dropped = this.outbox.filter((row) => gone.has(row.id))
    this.outbox = this.outbox.filter((row) => !gone.has(row.id))
    await this.cache.write(ids.map((id): CacheChange => ({ t: 'unqueue', id })))
    for (const chat of new Set(dropped.map((row) => row.chat))) this.say({ t: 'outbox', chat })
  }
  owes(message: string): boolean {
    return this.outbox.some((row) => postedIn(row.event) === message)
  }
  get rows(): readonly OutboxRow[] {
    return this.outbox
  }
  async retry(ids: readonly string[]): Promise<void> {
    const again = new Set(ids)
    const changes: CacheChange[] = []
    const chats = new Set<string>()
    for (const row of this.outbox) {
      if (!again.has(row.id) || !row.refused) continue
      row.refused = null
      row.tries = 0
      changes.push(markOf(row))
      chats.add(row.chat)
    }
    await this.cache.write(changes)
    for (const chat of chats) {
      this.say({ t: 'outbox', chat })
      void this.flush(chat)
    }
  }
  async flushAll(): Promise<void> {
    await Promise.all([...new Set(this.outbox.map((row) => row.chat))].map((chat) => this.flush(chat)))
  }
  private halted(): boolean {
    return this.stopped
  }
  async flush(chat: string): Promise<void> {
    if (this.sending.has(chat) || this.stopped) return
    this.sending.add(chat)
    clearTimeout(this.retries.get(chat))
    this.retries.delete(chat)
    let placedAny = false
    let later = false
    try {
      while (!this.halted()) {
        const open = this.outbox.filter((row) => row.chat === chat && !this.placed.has(row.id))
        const coming = new Set(
          open.flatMap((row) => (row.event.kind === 'post' && !row.refused ? [row.event.message] : [])),
        )
        const batch = open
          .filter((row) => !row.refused && !needsOf(row.event).some((one) => coming.has(one)))
          .slice(0, BATCH)
        if (!batch.length) break
        const answer = await this.remote.post(
          chat,
          batch.map((row) => row.event),
        )
        if (this.halted()) return
        if (answer === null) {
          later = true
          break
        }
        const targets = batch.flatMap((row) => (row.event.kind === 'delete' ? [row.event.target] : []))
        const seen = new Set(
          targets.length ? (await this.cache.messages(chat, targets)).map((one) => one.message.id) : [],
        )
        if (this.halted()) return
        const unseen = (row: OutboxRow) => row.event.kind === 'delete' && !seen.has(row.event.target)
        const changes: CacheChange[] = []
        const dropped: string[] = []
        const kept = batch.filter((row) => this.outbox.includes(row))
        if (answer === 'gone') {
          for (const row of kept) {
            row.refused = 'gone'
            changes.push(markOf(row))
          }
        } else {
          const results = new Map(answer.results.map((one) => [one.id, one]))
          for (const row of kept) {
            const result = results.get(row.id)
            if (!result) {
              later = true
            } else if ('refused' in result && result.refused !== 'rate' && unseen(row)) {
              dropped.push(row.id)
            } else if ('refused' in result) {
              if (result.refused === 'rate') {
                later = true
                row.tries += 1
              } else row.refused = result.refused
              changes.push(markOf(row))
            } else if (result.seq === 0) {
              dropped.push(row.id)
            } else {
              this.placed.set(row.id, result.seq)
              placedAny = true
            }
          }
        }
        await this.cache.write(changes)
        if (dropped.length) await this.drop(dropped)
        this.say({ t: 'outbox', chat })
        if (later) break
      }
    } finally {
      this.sending.delete(chat)
    }
    if (later) this.again(chat)
    else this.tries.delete(chat)
    if (!placedAny) return
    const held = this.chats.get(chat)
    if (held) this.settle(held)
    await this.sync(chat)
  }
  private again(chat: string): void {
    if (this.stopped || this.retries.has(chat)) return
    const tries = (this.tries.get(chat) ?? 0) + 1
    this.tries.set(chat, tries)
    this.retries.set(
      chat,
      setTimeout(() => {
        this.retries.delete(chat)
        void this.flush(chat)
      }, roomDelay(tries)),
    )
  }
  private settle(chat: CachedChat): void {
    const done = this.outbox
      .filter((row) => row.chat === chat.id && (this.placed.get(row.id) ?? Infinity) <= chat.seq)
      .map((row) => row.id)
    if (!done.length) return
    for (const id of done) this.placed.delete(id)
    void this.drop(done)
  }
  readTo(id: string, seq: number, back = false): boolean {
    const chat = this.chats.get(id)
    const row = chat?.row
    if (!chat || !row) return false
    if (back ? seq >= row.readSeq : seq <= row.readSeq) return false
    chat.readSeq = seq
    chat.row = { ...row, readSeq: seq, mentions: seq >= row.lastSeq ? 0 : row.mentions }
    void this.cache.write([{ t: 'chat', chat: { ...chat } }])
    this.say({ t: 'list' })
    return true
  }
  tellRead(chat: string, seq: number, back: boolean): Promise<boolean> {
    return this.remote.read(chat, seq, back)
  }
}
function markOf(row: OutboxRow): CacheChange {
  return { t: 'mark', id: row.id, tries: row.tries, refused: row.refused }
}
function needsOf(event: Event): string[] {
  const post = event.kind === 'schedule' ? event.post : event.kind === 'post' ? event : null
  if (post) return [post.parent, post.quote].filter((one): one is string => one !== undefined)
  return 'target' in event ? [event.target] : []
}
function keptOf(page: StatePage, messages: readonly Message[]): Kept[] {
  return messages.map((message) => ({ message, upto: page.seq, marks: marksOf(message, page.seq) }))
}
function metaWith(meta: Meta, event: Extract<Event, { kind: 'meta' }>): Meta {
  return {
    topic: event.topic ?? meta.topic,
    posting: event.posting ?? meta.posting,
    slowmode: event.slowmode ?? meta.slowmode,
  }
}
