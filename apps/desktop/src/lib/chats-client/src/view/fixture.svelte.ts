import {
  apply,
  type ChatState,
  chatState,
  type Event,
  type FileRef,
  type Logged,
  type Message,
  type Meta,
  mentionsIn,
  matches,
  type Notify,
  parseSearch,
  type Post,
  type Preview,
  type SearchQuery,
  ulid,
  type Who,
} from '@orden/chats'
import type { ChatCategory } from '@orden/chats/wire'
import {
  type ChatEntry,
  type ChatMember,
  type Chats,
  type ChatView,
  type Draft,
  draftKeyOf,
  type HistoryAsk,
  type Hit,
  joined,
  type Offer,
  type Presence,
  type RepliesView,
  type Scheduled,
  type Shown,
} from '../shapes'
import { heldFiles } from '../held-files.svelte'
import { dayOf } from './when'
import { neverShared } from '../web-notes'
import { fileNameOf } from '@orden/chats/file-name'

const OPENING = 100
const PAGE = 200
const MOST_HELD = 1000
interface Held {
  entry: ChatEntry
  state: ChatState
  ordered: Message[]
  at: Map<string, number>
  members: ChatMember[]
  pending: Shown[]
  scheduled: Scheduled[]
  views: Set<FixtureView | FixtureReplies>
  typing: { who: Who; parent?: string }[]
}
export function randomFrom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 2 ** 32
  }
}
const shown = (message: Message): Shown => ({ ...message, sending: false, refused: null })
const isMain = (message: Message) => message.parent === undefined || message.alsoToChat
export class FixtureChats implements Chats {
  readonly me: Who
  readonly accountId: string | null = 'me'
  list = $state.raw<ChatEntry[]>([])
  ready = true
  readonly blocked: readonly Who[] = []
  hides = (): boolean => false
  block = (): Promise<boolean> => Promise.resolve(false)
  unblock = (): Promise<boolean> => Promise.resolve(true)
  report = (): Promise<boolean> => Promise.resolve(false)
  delay = 250
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- the fixture's own books; `list` and the views are what draw
  private readonly held = new Map<string, Held>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly drafts = new Map<string, string>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly files = new Map<string, string>()
  readonly fileEpoch = 0
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly listeners = new Set<() => void>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly hearers = new Set<(chat: string, messages: readonly Message[]) => void>()
  private readonly random: () => number
  private readonly now: () => number
  constructor(me: Who, options: { seed?: number; now?: () => number } = {}) {
    this.me = me
    this.random = randomFrom(options.seed ?? 7)
    this.now = options.now ?? (() => Date.now())
  }
  add(name: string, members: ChatMember[], more: Partial<ChatEntry> = {}): string {
    const id = `c_${hexOf(this.random, 32)}`
    const entry: ChatEntry = {
      id,
      space: 's_team',
      root: '/spaces/Team',
      path: `/spaces/Team/${name}.chat`,
      name,
      role: 'write',
      members: members.length,
      lastSeq: 0,
      lastAt: null,
      lastBy: null,
      readSeq: 0,
      unread: 0,
      mentions: 0,
      notify: null,
      mutedUntil: null,
      meta: { topic: '', posting: 'writers', slowmode: 0 },
      ...more,
    }
    this.held.set(id, {
      entry,
      state: chatState(),
      ordered: [],
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- an index into `ordered`
      at: new Map(),
      members,
      pending: [],
      scheduled: [],
      // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who to tell
      views: new Set(),
      typing: [],
    })
    this.list = [...this.list, entry]
    return id
  }
  place(chat: string, author: Who, event: Event, at = this.now()): void {
    const held = this.must(chat)
    const logged = { ...event, seq: held.state.seq + 1, at, author } as Logged
    const changed = apply(held.state, logged)
    for (const one of changed) {
      if (!isMain(one)) continue
      const index = held.at.get(one.id)
      if (index === undefined) {
        held.at.set(one.id, held.ordered.length)
        held.ordered.push(one)
      } else held.ordered[index] = one
    }
    const entry = { ...held.entry }
    if (event.kind === 'post') {
      entry.lastSeq = logged.seq
      entry.lastAt = at
      entry.lastBy = author
      if (author === this.me) entry.readSeq = logged.seq
      else {
        entry.unread += 1
        if (event.mentions?.includes(this.me)) entry.mentions += 1
      }
    }
    if (event.kind === 'meta') entry.meta = { ...held.state.meta }
    this.setEntry(chat, entry)
    for (const view of held.views) view.refresh()
    if (event.kind === 'post' && author !== this.me) {
      for (const hear of this.hearers) hear(chat, changed)
    }
  }
  speak(chat: string, author: Who, body: string, more: Partial<Post> = {}): string {
    const message = this.id()
    this.place(chat, author, { kind: 'post', id: this.id(), message, body, ...more })
    return message
  }
  seat(chat: string, members: ChatMember[]): void {
    const held = this.must(chat)
    held.members = members
    this.setEntry(chat, { ...held.entry, members: members.length })
    for (const view of held.views) view.refresh()
  }
  typing(chat: string, who: Who, on: boolean, parent?: string): void {
    const held = this.must(chat)
    held.typing = held.typing.filter((one) => one.who !== who)
    if (on) held.typing.push({ who, ...(parent ? { parent } : {}) })
    for (const view of held.views) view.refresh()
  }
  readHere(chat: string, seq: number, unread = 0): void {
    this.setEntry(chat, { ...this.must(chat).entry, readSeq: seq, unread, mentions: 0 })
  }
  id(): string {
    return ulid(this.now(), this.random)
  }
  must(chat: string): Held {
    const held = this.held.get(chat)
    if (!held) throw new Error(`no chat ${chat}`)
    return held
  }
  ordered(chat: string): readonly Message[] {
    return this.must(chat).ordered
  }
  private setEntry(chat: string, entry: ChatEntry): void {
    this.must(chat).entry = entry
    this.list = this.list.map((one) => (one.id === chat ? entry : one))
    for (const listener of this.listeners) listener()
  }
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  heard(listener: (chat: string, messages: readonly Message[]) => void): () => void {
    this.hearers.add(listener)
    return () => this.hearers.delete(listener)
  }
  entry(chat: string): ChatEntry | null {
    return this.list.find((one) => one.id === chat) ?? null
  }
  message(chat: string, id: string): Promise<Message | null> {
    const held = this.held.get(chat)
    return Promise.resolve(held?.state.messages.get(id) ?? null)
  }
  markRead(chat: string, seq: number): Promise<void> {
    if (seq > (this.entry(chat)?.readSeq ?? 0)) this.readHere(chat, seq)
    return Promise.resolve()
  }
  open(chat: string): ChatView {
    const view = new FixtureView(this, chat)
    void view.open()
    return view
  }
  hold(chat: string, view: FixtureView | FixtureReplies): void {
    this.must(chat).views.add(view)
  }
  release(chat: string, view: FixtureView | FixtureReplies): void {
    this.must(chat).views.delete(view)
  }
  async send(chat: string, event: Event): Promise<void> {
    const held = this.must(chat)
    if (event.kind === 'schedule') {
      held.scheduled = [
        ...held.scheduled.filter((one) => one.post.message !== event.post.message),
        { id: event.post.message, sendAt: event.sendAt, post: event.post },
      ]
      return
    }
    if (event.kind === 'post') held.scheduled = held.scheduled.filter((one) => one.post.message !== event.message)
    if (event.kind === 'delete' && held.scheduled.some((one) => one.post.message === event.target)) {
      held.scheduled = held.scheduled.filter((one) => one.post.message !== event.target)
      return
    }
    if (event.kind !== 'post') {
      this.place(chat, this.me, event)
      return
    }
    held.pending = [...held.pending, { ...outboxMessage(event, this.me, this.now()), sending: true, refused: null }]
    for (const view of held.views) view.refresh()
    await new Promise((done) => setTimeout(done, this.delay))
    held.pending = held.pending.filter((one) => one.id !== event.message)
    this.place(chat, this.me, event)
    for (const { hash, preview = hash } of event.files ?? []) {
      await Promise.all([this.fileUrl(chat, hash), this.fileUrl(chat, preview)])
    }
    heldFiles.letGo((one) => one.message === event.message)
  }
  private postOf(chat: string, draft: Draft): Post {
    const mentions = mentionsIn(
      draft.body,
      this.must(chat).members.map((one) => ({ who: one.who, name: one.name ?? '' })),
    )
    return {
      kind: 'post',
      id: this.id(),
      message: draft.message ?? this.id(),
      body: draft.body,
      ...(draft.parent ? { parent: draft.parent } : {}),
      ...(draft.quote ? { quote: draft.quote } : {}),
      ...(draft.files?.length ? { files: draft.files } : {}),
      ...(draft.poll ? { poll: draft.poll } : {}),
      ...(draft.preview ? { preview: draft.preview } : {}),
      ...(draft.via ? { via: draft.via } : {}),
      ...(draft.parent && draft.alsoToChat ? { alsoToChat: true } : {}),
      ...(mentions.length ? { mentions } : {}),
    }
  }
  async post(chat: string, draft: Draft): Promise<string> {
    const post = this.postOf(chat, draft)
    await this.send(chat, post)
    return post.message
  }
  async schedule(chat: string, draft: Draft, sendAt: number): Promise<string> {
    const post = this.postOf(chat, draft)
    await this.send(chat, { kind: 'schedule', id: this.id(), sendAt, post })
    return post.message
  }
  readonly retry = () => Promise.resolve()
  readonly linking = () => Promise.resolve<Hit[]>([])
  readonly preview = () => Promise.resolve<Preview | null>(null)
  scheduled(chat: string): Promise<Scheduled[]> {
    return Promise.resolve([...this.must(chat).scheduled])
  }
  edit(chat: string, message: string, body: string, files?: FileRef[]): Promise<void> {
    return this.send(chat, {
      kind: 'edit',
      id: this.id(),
      target: message,
      body,
      ...(files ? { files } : {}),
    })
  }
  remove(chat: string, message: string): Promise<void> {
    return this.send(chat, { kind: 'delete', id: this.id(), target: message })
  }
  react(chat: string, message: string, emoji: string, on: boolean): Promise<void> {
    return this.send(chat, { kind: 'react', id: this.id(), target: message, emoji, on })
  }
  pin(chat: string, message: string, on: boolean): Promise<void> {
    return this.send(chat, { kind: 'pin', id: this.id(), target: message, on })
  }
  vote(chat: string, message: string, answers: number[], close = false): Promise<void> {
    return this.send(chat, { kind: 'vote', id: this.id(), target: message, answers, ...(close ? { close } : {}) })
  }
  setMeta(chat: string, meta: Partial<Meta>): Promise<void> {
    return this.send(chat, { kind: 'meta', id: this.id(), ...meta })
  }
  async unsend(chat: string): Promise<string | null> {
    const now = this.now()
    const last = [...this.must(chat).ordered]
      .reverse()
      .find((one) => one.author === this.me && !one.deleted && now - one.at <= 15_000)
    if (!last) return null
    await this.remove(chat, last.id)
    return last.body
  }
  discard(chat: string, message: string): Promise<void> {
    const held = this.must(chat)
    held.pending = held.pending.filter((one) => one.id !== message)
    for (const view of held.views) view.refresh()
    return Promise.resolve()
  }
  notifyFor(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<void> {
    this.setEntry(chat, { ...this.must(chat).entry, notify, mutedUntil })
    return Promise.resolve()
  }
  members(chat: string): Promise<ChatMember[]> {
    return Promise.resolve(this.must(chat).members)
  }
  parse(query: string): SearchQuery {
    return parseSearch(query, dayOf(this.now()))
  }
  search(query: string, chat?: string): Promise<Hit[]> {
    const read = this.parse(query)
    const hits: Hit[] = []
    for (const [id, held] of this.held) {
      if (chat !== undefined && chat !== id) continue
      for (const message of held.state.messages.values()) {
        const hit = {
          message,
          chat: held.entry.name ?? '',
          me: this.me,
          namesOf: (who: Who) => held.members.filter((one) => one.who === who).map((one) => one.name ?? ''),
          dayOf,
        }
        if (matches(read, hit)) hits.push({ chat: id, message })
      }
    }
    return Promise.resolve(hits.sort((a, b) => b.message.at - a.message.at))
  }
  draft(chat: string): string {
    return this.drafts.get(chat) ?? ''
  }
  keepDraft(chat: string, text: string): void {
    if (text) this.drafts.set(chat, text)
    else this.drafts.delete(chat)
  }
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- who to tell
  private readonly offered = new Set<(offer: Offer) => void>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- likewise
  private readonly waitingOffers = new Map<string, Offer>()
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- the fixture's own books
  readonly reaches = new Map<string, { missing: ChatMember[]; share: boolean }>()
  offer(chat: string, text: string, more: { parent?: string; note?: string } = {}): void {
    const key = draftKeyOf(chat, more.parent)
    this.keepDraft(key, joined(this.draft(key), text))
    const offer: Offer = { chat, ...more }
    this.waitingOffers.set(key, offer)
    for (const hear of this.offered) hear(offer)
  }
  takeOffer(chat: string, parent?: string): Offer | null {
    const key = draftKeyOf(chat, parent)
    const offer = this.waitingOffers.get(key) ?? null
    this.waitingOffers.delete(key)
    return offer
  }
  noteReach(_chat: string, path: string) {
    const reach = this.reaches.get(path) ?? null
    return Promise.resolve(reach && neverShared(path) ? { ...reach, share: false } : reach)
  }
  shareNote(_chat: string, path: string): Promise<boolean> {
    if (neverShared(path)) return Promise.resolve(false)
    this.reaches.delete(path)
    return Promise.resolve(true)
  }
  offers(listener: (offer: Offer) => void): () => void {
    this.offered.add(listener)
    return () => this.offered.delete(listener)
  }
  history(chat: string, ask: HistoryAsk): Promise<Message[]> {
    const state = this.must(chat).state
    const asked = ask.around === undefined ? undefined : state.messages.get(ask.around)
    if (ask.around !== undefined && !asked) return Promise.resolve([])
    const parent = ask.parent ?? (asked?.parent && !asked.alsoToChat ? asked.parent : undefined)
    const all = [...state.messages.values()]
      .filter((one) => (parent === undefined ? !one.parent || one.alsoToChat : one.parent === parent))
      .sort((a, b) => a.seq - b.seq)
    if (ask.around !== undefined) {
      const at = all.findIndex((one) => one.id === ask.around)
      if (at < 0) return Promise.resolve([])
      const from = Math.max(0, at - Math.floor(ask.limit / 2))
      return Promise.resolve(all.slice(from, from + ask.limit))
    }
    if (ask.after !== undefined) {
      const after = ask.after
      return Promise.resolve(all.filter((one) => one.seq > after).slice(0, ask.limit))
    }
    const before = ask.before ?? Number.MAX_SAFE_INTEGER
    return Promise.resolve(all.filter((one) => one.seq < before).slice(-ask.limit))
  }
  upload(bytes: Uint8Array): Promise<string | null> {
    const hash = hexOf(this.random, 64)
    this.files.set(hash, URL.createObjectURL(new Blob([bytes.slice()])))
    return Promise.resolve(hash)
  }
  filed(url: string): string {
    const hash = hexOf(this.random, 64)
    this.files.set(hash, url)
    return hash
  }
  async fileBlob(chat: string, hash: string): Promise<Blob | null> {
    const url = await this.fileUrl(chat, hash)
    if (!url) return null
    return fetch(url).then(
      (answer) => (answer.ok ? answer.blob() : null),
      () => null,
    )
  }
  fileUrl(_chat: string, hash: string): Promise<string | null> {
    const held = heldFiles.blobOf(hash)
    if (held) this.files.set(hash, URL.createObjectURL(held))
    return Promise.resolve(this.files.get(hash) ?? pictureOf(hash))
  }
  make(folder: string, name: string): Promise<string | null> {
    const id = this.add(name, [{ who: this.me, name: 'Me', role: 'owner' }])
    const path = `${folder}/${name}.chat`
    this.setEntry(id, { ...this.must(id).entry, path })
    return Promise.resolve(path)
  }
  chatAt(path: string): Promise<string | null> {
    return Promise.resolve(this.list.find((one) => one.path === path)?.id ?? null)
  }
  categories = $state.raw<readonly ChatCategory[]>([])
  makeCategory(space: string, name: string): Promise<string | null> {
    const id = `k_${hexOf(this.random, 32)}`
    const place = Math.max(0, ...this.categories.map((one) => one.place)) + 1
    this.categories = [...this.categories, { id, space, name, place }]
    return Promise.resolve(id)
  }
  changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean> {
    this.categories = this.categories
      .map((one) => (one.id === id ? { ...one, ...change } : one))
      .sort((one, other) => one.place - other.place)
    return Promise.resolve(true)
  }
  dropCategory(id: string): Promise<boolean> {
    this.categories = this.categories.filter((one) => one.id !== id)
    for (const one of this.list) if (one.category === id) this.setEntry(one.id, { ...one, category: null, place: null })
    return Promise.resolve(true)
  }
  fileChat(chat: string, category: string | null, place: number | null): Promise<boolean> {
    this.setEntry(chat, { ...this.must(chat).entry, category, place })
    return Promise.resolve(true)
  }
}
function outboxMessage(post: Post, author: Who, at: number): Message {
  return {
    id: post.message,
    seq: Number.MAX_SAFE_INTEGER,
    at,
    author,
    body: post.body,
    alsoToChat: post.alsoToChat === true,
    files: post.files ?? [],
    mentions: post.mentions ?? [],
    reactions: {},
    pinned: false,
    history: [],
    deleted: false,
    replies: 0,
    ...(post.parent === undefined ? {} : { parent: post.parent }),
    ...(post.quote === undefined ? {} : { quote: post.quote }),
    ...(post.poll ? { poll: { ...post.poll, votes: {} } } : {}),
    ...(post.preview ? { preview: post.preview } : {}),
  }
}
class FixtureView implements ChatView {
  messages = $state.raw<Shown[]>([])
  pending = $state.raw<Shown[]>([])
  atStart = $state(true)
  atEnd = $state(true)
  loading = $state(true)
  members = $state.raw<ChatMember[]>([])
  presence = $state.raw<Presence>({ here: [], typing: [] })
  lineAt = $state(0)
  private low = 0
  private high = Infinity
  private readonly listeners = new Set<() => void>()
  constructor(
    private readonly store: FixtureChats,
    readonly chat: string,
  ) {
    this.lineAt = store.entry(chat)?.readSeq ?? 0
    store.hold(chat, this)
  }
  get entry(): ChatEntry | null {
    return this.store.entry(this.chat)
  }
  get meta(): Meta {
    return this.entry?.meta ?? { topic: '', posting: 'writers', slowmode: 0 }
  }
  get role() {
    return this.entry?.role ?? null
  }
  open(): Promise<void> {
    const all = this.store.ordered(this.chat)
    const head = all.at(-1)?.seq ?? 0
    if (this.lineAt > 0 && this.lineAt < head) this.around(this.lineAt + 1)
    else this.window(Math.max(0, all.length - OPENING), all.length)
    this.loading = false
    return Promise.resolve()
  }
  private window(from: number, to: number): void {
    const all = this.store.ordered(this.chat)
    if (to - from > MOST_HELD) to = from + MOST_HELD
    this.low = all[from]?.seq ?? 0
    this.high = to >= all.length ? Infinity : (all[to - 1]?.seq ?? Infinity)
    this.refresh()
  }
  private indexOf(seq: number): number {
    const all = this.store.ordered(this.chat)
    let low = 0
    let high = all.length
    while (low < high) {
      const middle = (low + high) >> 1
      if ((all[middle]?.seq ?? 0) < seq) low = middle + 1
      else high = middle
    }
    return low
  }
  private around(seq: number): void {
    const at = this.indexOf(seq)
    const from = Math.max(0, at - OPENING / 2)
    this.window(from, from + OPENING)
  }
  refresh(): void {
    const held = this.store.must(this.chat)
    const all = held.ordered
    const { from, to } = this.shownSpan()
    this.messages = all.slice(from, to).map(shown)
    this.atStart = from === 0
    this.atEnd = to >= all.length
    this.pending = held.pending.filter(isMain)
    this.members = held.members
    this.presence = { here: [this.store.me], typing: [...held.typing] }
    for (const listener of this.listeners) listener()
  }
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  private shownSpan(): { from: number; to: number } {
    const to = this.high === Infinity ? this.store.ordered(this.chat).length : this.indexOf(this.high + 1)
    return { from: this.indexOf(this.low), to }
  }
  older(): Promise<void> {
    const { from, to } = this.shownSpan()
    const next = Math.max(0, from - PAGE)
    this.window(next, Math.min(to, next + MOST_HELD))
    return Promise.resolve()
  }
  newer(): Promise<void> {
    const { from, to } = this.shownSpan()
    const next = Math.min(this.store.ordered(this.chat).length, to + PAGE)
    this.window(Math.max(from, next - MOST_HELD), next)
    return Promise.resolve()
  }
  jump(message: string): Promise<boolean> {
    const found = this.store.must(this.chat).state.messages.get(message)
    if (!found) return Promise.resolve(false)
    this.around(found.seq)
    return Promise.resolve(true)
  }
  latest(): Promise<void> {
    const all = this.store.ordered(this.chat)
    this.window(Math.max(0, all.length - OPENING), all.length)
    return Promise.resolve()
  }
  replies(parent: string): RepliesView {
    return new FixtureReplies(this.store, this.chat, parent)
  }
  read(seq: number): void {
    const entry = this.store.entry(this.chat)
    if (entry && seq > entry.readSeq) this.store.readHere(this.chat, seq)
  }
  markUnread(seq: number): void {
    this.lineAt = Math.max(0, seq - 1)
    const unread = this.store.ordered(this.chat).filter((one) => one.seq >= seq).length
    this.store.readHere(this.chat, this.lineAt, unread)
  }
  typed(): void {
    // Nobody else is listening to a fixture.
  }
  close(): void {
    this.store.release(this.chat, this)
  }
}
class FixtureReplies implements RepliesView {
  messages = $state.raw<Shown[]>([])
  pending = $state.raw<Shown[]>([])
  parent = $state.raw<Shown | null>(null)
  atStart = true
  atEnd = true
  loading = false
  private readonly listeners = new Set<() => void>()
  constructor(
    private readonly store: FixtureChats,
    private readonly chat: string,
    private readonly id: string,
  ) {
    store.hold(chat, this)
    this.refresh()
  }
  refresh(): void {
    const held = this.store.must(this.chat)
    const all = [...held.state.messages.values()]
    const parent = held.state.messages.get(this.id)
    this.parent = parent ? shown(parent) : null
    this.messages = all
      .filter((one) => one.parent === this.id)
      .sort((a, b) => a.seq - b.seq)
      .map(shown)
    this.pending = held.pending.filter((one) => one.parent === this.id)
    for (const listener of this.listeners) listener()
  }
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  close(): void {
    this.store.release(this.chat, this)
  }
}
function pictureOf(hash: string): string {
  const hue = (parseInt(hash.slice(0, 2), 16) || 0) * 1.4
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="hsl(${hue} 55% 62%)"/>` +
    `<stop offset="1" stop-color="hsl(${(hue + 50) % 360} 60% 38%)"/></linearGradient></defs>` +
    `<rect width="480" height="320" fill="url(#g)"/>` +
    `<circle cx="360" cy="90" r="38" fill="hsl(${(hue + 30) % 360} 80% 85%)" opacity=".8"/>` +
    `<path d="M0 260 L140 150 L250 240 L330 190 L480 290 L480 320 L0 320 Z" fill="hsl(${hue} 40% 25%)" opacity=".7"/>` +
    `</svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}
const hexOf = (random: () => number, length: number) =>
  Array.from({ length }, () => Math.floor(random() * 16).toString(16)).join('')
export function fixtureFile(random: () => number, more: Omit<FileRef, 'hash' | 'name'> & { name: string }): FileRef {
  return { hash: hexOf(random, 64), ...more, name: fileNameOf(more.name) }
}
