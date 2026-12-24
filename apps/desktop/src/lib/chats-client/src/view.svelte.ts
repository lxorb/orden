import type { Kept, Message, Who } from '@orden/chats'
import { unawaited } from '@orden/contracts'
import { TYPING_EVERY, TYPING_SHOWN } from '@orden/chats/limits'
import { retrying } from '../../platform/src/api'
import type { ChatEntry, ChatMember, Presence, Scheduled, Shown } from './shapes'
import { scheduledAfter, type Step, stepOf } from './scheduled'
import { type ChatCache, isMain } from './cache'
import type { Change, ChatEngine } from './engine'
import { type Filter, overlay } from './overlay'
import type { Seen } from '@orden/chats/hidden'
import type { Heard, Live } from './socket'
import { firstOf, lastOf, MOST_HELD, newestOf, oldestOf, type Span, taken, UNREAD, type Wrote } from './span'

const OPENING = 100
const PAGE = 200
const typistOf = (who: Who, parent: string | undefined) => `${who}\u0000${parent ?? ''}`
export interface Host {
  engine: ChatEngine
  cache: ChatCache
  me(): Who
  entry(chat: string): ChatEntry | null
  live(chat: string, since: () => number, heard: Heard): Promise<Live | null>
  members(chat: string): Promise<ChatMember[]>
  scheduled(chat: string): Promise<Scheduled[] | null>
  profile(chat: string, who: Who): void
  release(chat: string): boolean
  seen: Seen
}
class Listing {
  messages = $state.raw<Shown[]>([])
  pending = $state.raw<Shown[]>([])
  protected readonly opening: number = OPENING
  protected readonly least: number = 1
  protected closed = false
  private span = $state.raw(UNREAD)
  private page = $state.raw<{ readonly since: Wrote[] } | null>(null)
  private readonly listeners = new Set<() => void>()
  constructor(
    readonly chat: string,
    protected readonly host: Host,
    private readonly scope: string | undefined,
  ) {}
  protected readonly filter: Filter = (message) =>
    this.scope === undefined ? isMain(message) : message.parent === this.scope
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  get atStart(): boolean {
    return this.span.atStart
  }
  get atEnd(): boolean {
    return this.span.atEnd
  }
  get ready(): boolean {
    return this.span !== UNREAD
  }
  get loading(): boolean {
    return this.page !== null
  }
  heard(change: Change): void {
    if (change.t === 'outbox') this.draw()
    if (change.t !== 'messages') return
    if (change.whole) {
      unawaited(this.again())
      return
    }
    this.page?.since.push(change)
    this.put(taken(this.span, change, this.filter))
  }
  private again(): Promise<void> {
    const { rows, atEnd } = this.span
    const middle = rows[rows.length >> 1]
    if (!middle) return this.first()
    const many = rows.length
    return atEnd ? this.latest(Math.max(this.opening, many), many) : this.around(middle.message.seq, many)
  }
  protected first(): Promise<void> {
    return this.latest()
  }
  private put(span: Span): void {
    if (span === this.span) return
    this.span = this.page ? span : newestOf(span)
    this.draw()
  }
  async older(): Promise<void> {
    const first = firstOf(this.span)
    if (this.atStart || this.loading || first === undefined) return
    await this.paged(async () => {
      const longer = await this.before(first, PAGE)
      return (span) => {
        const now = longer(span)
        return now === span ? span : oldestOf(now)
      }
    })
  }
  private async before(seq: number, limit: number): Promise<(span: Span) => Span> {
    const { rows, whole } = await this.filled(this.rows({ before: seq, limit }), (some) => some.length >= limit)
    const atStart = rows.length < limit && whole
    return (span) => {
      const older = rows.filter((one) => one.message.seq < (firstOf(span) ?? Infinity))
      return older.length || atStart ? { rows: [...older, ...span.rows], atStart, atEnd: span.atEnd } : span
    }
  }
  async newer(): Promise<void> {
    if (this.atEnd || this.loading) return
    await this.paged(async () => {
      const rows = await this.rows({ after: lastOf(this.span) ?? 0, limit: PAGE })()
      return (span) => ({ ...span, rows: [...span.rows, ...rows], atEnd: rows.length < PAGE })
    })
  }
  async latest(limit = this.opening, least = this.least): Promise<void> {
    const placed = await this.paged(async () => {
      const { rows, whole } = await this.filled(this.rows({ limit }), (some) => some.length >= least)
      return () => ({ rows, atStart: rows.length < limit && whole, atEnd: true })
    })
    if (placed) await this.topUp()
  }
  async topUp(): Promise<void> {
    const room = this.opening - this.span.rows.length
    if (this.atStart || this.loading || room <= 0) return
    await this.paged(() => this.before(firstOf(this.span) ?? Number.MAX_SAFE_INTEGER, room))
  }
  protected async around(seq: number, limit = OPENING): Promise<void> {
    await this.paged(async () => {
      const half = Math.floor(limit / 2)
      const older = (some: readonly Kept[]) => some.filter((one) => one.message.seq < seq).length
      const near = this.rows({ around: seq, limit })
      const { rows, whole } = await this.filled(near, (some) => older(some) >= half)
      const before = older(rows)
      const atStart = before < half && whole
      return () => ({ rows, atStart, atEnd: rows.length - before < limit - half })
    })
  }
  private complete(): boolean {
    return this.host.engine.chats.get(this.chat)?.complete === true
  }
  protected async filled(
    read: () => Promise<Kept[]>,
    enough: (rows: readonly Kept[]) => boolean,
  ): Promise<{ rows: Kept[]; whole: boolean }> {
    for (;;) {
      const whole = this.complete()
      const rows = await read()
      if (whole || enough(rows)) return { rows, whole }
      const more = await this.host.engine.fill(this.chat).catch(() => false)
      if (this.closed || (!more && !this.complete())) return { rows, whole }
    }
  }
  private rows(where: { before?: number; after?: number; around?: number; limit: number }) {
    const parent = this.scope === undefined ? {} : { parent: this.scope }
    return () => this.host.cache.window({ chat: this.chat, ...parent, ...where })
  }
  private async paged(asked: () => Promise<(span: Span) => Span>): Promise<boolean> {
    const page = { since: [] as Wrote[] }
    this.page = page
    const placed = await asked().catch((error: unknown) => {
      if (this.page === page) this.page = null
      throw error
    })
    if (this.page !== page) return false
    this.page = null
    this.put(page.since.reduce((span, change) => taken(span, change, this.filter), placed(this.span)))
    return true
  }
  protected draw(): void {
    const outbox = this.host.engine.pending(this.chat)
    const { messages, pending } = overlay(this.span.rows, outbox, this.host.me(), this.filter, this.host.seen)
    this.messages = messages
    this.pending = pending
    for (const listener of this.listeners) listener()
  }
}
class Replies extends Listing {
  protected override readonly opening = MOST_HELD
  protected override readonly least = 0
  parent = $state.raw<Shown | null>(null)
  constructor(
    chat: string,
    host: Host,
    private readonly parentId: string,
    private readonly done: (replies: Replies) => void,
  ) {
    super(chat, host, parentId)
  }
  async open(): Promise<void> {
    await Promise.all([this.latest(), this.drawParent()])
  }
  override heard(change: Change): void {
    super.heard(change)
    if (change.t !== 'messages') return
    if (change.whole || change.kept.some((one) => one.message.id === this.parentId)) void this.drawParent()
  }
  seenAgain(): void {
    this.draw()
    void this.drawParent()
  }
  private async drawParent(): Promise<void> {
    const [kept] = await this.host.cache.messages(this.chat, [this.parentId])
    const { messages } = overlay(
      kept ? [kept] : [],
      this.host.engine.pending(this.chat),
      this.host.me(),
      () => true,
      this.host.seen,
    )
    this.parent = messages[0] ?? null
  }
  close(): void {
    this.closed = true
    this.done(this)
  }
}
export class View extends Listing {
  members = $state.raw<ChatMember[]>([])
  presence = $state.raw<Presence>({ here: [], typing: [] })
  lineAt = $state(0)
  scheduled = $state.raw<Scheduled[]>([])
  private told: readonly Scheduled[] = []
  private sinceAsked: Step[] | null = null
  private readonly scheduledOwed = retrying(() => void this.askScheduled())
  private socket: Live | null = null
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who is told; nothing renders from it
  private readonly replying = new Set<Replies>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- `presence` is what renders
  private readonly typists = new Map<string, { who: Who; parent?: string; until: number }>()
  private typingTimer: ReturnType<typeof setTimeout> | undefined
  private typedAt = 0
  private relists = 0
  private stopListening: (() => void) | null = null
  constructor(chat: string, host: Host) {
    super(chat, host, undefined)
    this.lineAt = host.entry(chat)?.readSeq ?? 0
    this.stopListening = host.engine.listen((change) => {
      if ('chat' in change && change.chat !== this.chat) return
      if (change.t === 'taken') {
        this.step(change.events.flatMap(stepOf))
        void this.askScheduled()
      }
      if (change.t === 'messages') {
        this.wrote(change.arrived)
        const placed = [...change.kept.map((one) => one.message.id), ...change.gone]
        this.step(placed.map((message) => ({ message, held: null })))
      }
      if (change.t === 'outbox') this.step([])
      this.heard(change)
      for (const one of this.replying) one.heard(change)
    })
  }
  get entry(): ChatEntry | null {
    return this.host.entry(this.chat)
  }
  get meta() {
    return this.entry?.meta ?? { topic: '', posting: 'writers' as const, slowmode: 0 }
  }
  get role() {
    return this.entry?.role ?? null
  }
  protected override first(): Promise<void> {
    const head = this.host.engine.chats.get(this.chat)?.seq ?? 0
    return this.lineAt > 0 && this.lineAt < head ? this.around(this.lineAt + 1) : this.latest()
  }
  async open(): Promise<void> {
    setTimeout(() => {
      if (this.closed) return
      void this.askScheduled()
      void this.connect()
      this.relist()
    }, 0)
    await Promise.all([this.first(), this.host.engine.sync(this.chat)])
    await this.topUp()
  }
  private step(steps: readonly Step[]): void {
    this.told = scheduledAfter(this.told, steps)
    this.sinceAsked?.push(...steps)
    const waiting = this.host.engine.pending(this.chat).filter((row) => !row.refused)
    this.scheduled = scheduledAfter(
      this.told,
      waiting.flatMap((row) => stepOf(row.event)),
    )
  }
  private async askScheduled(): Promise<void> {
    const since: Step[] = []
    this.sinceAsked = since
    const told = await this.host.scheduled(this.chat).catch(() => null)
    if (this.sinceAsked !== since || this.closed) return
    this.sinceAsked = null
    if (!told) {
      this.scheduledOwed.again()
      return
    }
    this.scheduledOwed.rest()
    this.told = told
    this.step(since)
  }
  relist(): void {
    const asked = ++this.relists
    void this.host.members(this.chat).then((members) => {
      if (!this.closed && asked === this.relists) {
        this.members = members
        this.drawPresence()
      }
    })
  }
  async jump(message: string): Promise<Message | null> {
    const found = () => this.host.cache.messages(this.chat, [message])
    const [kept] = (await this.filled(found, (some) => some.length > 0)).rows
    if (!kept) return null
    if (isMain(kept.message)) await this.around(kept.message.seq)
    return kept.message
  }
  seenAgain(): void {
    this.draw()
    for (const one of this.replying) one.seenAgain()
  }
  replies(parent: string): Replies {
    const replies = new Replies(this.chat, this.host, parent, (one) => this.replying.delete(one))
    this.replying.add(replies)
    void replies.open()
    return replies
  }
  read(seq: number): void {
    if (seq <= this.unreadTo || !this.host.engine.readTo(this.chat, seq)) return
    this.tellRead({ seq, back: false })
  }
  private unreadTo = 0
  markUnread(seq: number): void {
    const place = Math.max(0, seq - 1)
    this.unreadTo = this.host.engine.chats.get(this.chat)?.seq ?? seq
    this.lineAt = place
    if (this.host.engine.readTo(this.chat, place, true)) this.tellRead({ seq: place, back: true })
  }
  typed(parent?: string): void {
    const now = Date.now()
    if (now - this.typedAt < TYPING_EVERY) return
    if (this.socket?.typing(parent)) this.typedAt = now
  }
  close(): void {
    if (this.closed || !this.host.release(this.chat)) return
    this.closed = true
    for (const one of this.replying) one.close()
    this.socket?.close()
    this.socket = null
    this.stopListening?.()
    this.scheduledOwed.rest()
    clearTimeout(this.typingTimer)
  }
  private readTimer: ReturnType<typeof setTimeout> | undefined
  private untold: { seq: number; back: boolean } | null = null
  private tellRead(place: { seq: number; back: boolean }): void {
    clearTimeout(this.readTimer)
    this.untold = place
    if (!place.back && this.socket?.read(place.seq)) {
      this.untold = null
      return
    }
    this.readTimer = setTimeout(() => {
      void this.host.engine.tellRead(this.chat, place.seq, place.back).then((told) => {
        if (told && this.untold === place) this.untold = null
      })
    }, 500)
  }
  private async connect(): Promise<void> {
    const engine = this.host.engine
    const live = await this.host.live(this.chat, () => engine.chats.get(this.chat)?.seq ?? 0, {
      events: (events) => void engine.heard(this.chat, events),
      behind: (seq) => engine.behind(this.chat, seq),
      typing: (who, parent) => this.typing(who, parent),
      read: (who, seq) => {
        if (who === this.host.me()) engine.readTo(this.chat, seq)
      },
      here: (who) => {
        this.presence = { ...this.presence, here: who }
      },
      profile: (who) => this.host.profile(this.chat, who),
      scheduled: () => void this.askScheduled(),
      state: (open) => {
        if (!open) {
          this.presence = { ...this.presence, here: [] }
          return
        }
        void engine.sync(this.chat)
        void this.askScheduled()
        for (const one of [this, ...this.replying]) void one.topUp()
        if (this.untold) this.tellRead(this.untold)
      },
      ended: () => void engine.refresh(),
    })
    if (this.closed) live?.close()
    else this.socket = live
  }
  private typing(who: Who, parent: string | undefined): void {
    if (who === this.host.me()) return
    this.typists.set(typistOf(who, parent), {
      who,
      ...(parent ? { parent } : {}),
      until: Date.now() + TYPING_SHOWN,
    })
    this.drawPresence()
  }
  private wrote(messages: readonly Message[]): void {
    const done = messages.filter((one) => this.typists.delete(typistOf(one.author, one.parent)))
    if (done.length) this.drawPresence()
  }
  private drawPresence(): void {
    const now = Date.now()
    for (const [key, one] of this.typists) if (one.until <= now) this.typists.delete(key)
    const typing = [...this.typists.values()].map(({ who, parent }) => (parent ? { who, parent } : { who }))
    this.presence = { here: this.presence.here, typing }
    clearTimeout(this.typingTimer)
    const next = [...this.typists.values()].reduce((low, one) => Math.min(low, one.until), Infinity)
    if (Number.isFinite(next)) {
      this.typingTimer = setTimeout(() => this.drawPresence(), Math.max(0, next - now))
    }
  }
}
