import { createSubscriber } from 'svelte/reactivity'
import type { Event, Message, Meta, Notify, Post, Who } from '@orden/chats'
import { type Seen, seenBy } from '@orden/chats/hidden'
import { ulid } from '@orden/chats/ids'
import { MOST_FILES, UNSEND_WITHIN } from '@orden/chats/limits'
import { type ChatCategory, chatPokeOf, isWho } from '@orden/chats/wire'
import { unawaited } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { isNative, amend, stored, waited } from '../../platform/src/api'
import { type ChatCache, isMain, leave, type RowChange } from './cache'
import { Counts } from './counts'
import { Drafts } from './drafts'
import { ChatEngine } from './engine'
import { ChatFiles } from './files.svelte'
import { heldFiles } from './held-files.svelte'
import { Once } from './once'
import { forgetMoves, ownPointersHere, ownPointersOf } from './places'
import { Pointed } from './pointed'
import { chatName } from './pointers'
import { linksTo, searchCopy } from './search'
import { type Grounds, onAccount, remoteFor } from './server'
import {
  type ChatEntry,
  type ChatMember,
  type Draft,
  editKeyOf,
  type HistoryAsk,
  type Hit,
  OtherAccount,
  type Scheduled,
  unlessOtherAccount,
} from './shapes'
import { type Host, View } from './view.svelte'

const BLOCKED = 'orden:chat-blocked'
const HEARD_FIRST = 500
const HEARD_LAST = 16_000
const neverShared = (path: string) => /\.url$/i.test(path)
const newId = () => ulid(Date.now(), Math.random)
function keptBlocks(id: string): Who[] {
  const kept = stored(`${BLOCKED}:${id}`)
  return Array.isArray(kept) ? kept.filter(isWho) : []
}
type Recategorise = (now: readonly ChatCategory[]) => readonly ChatCategory[]
interface Here {
  readonly engine: ChatEngine
  readonly cache: ChatCache
  readonly counts: Counts
  readonly pointed: Pointed | null
  readonly drafts: Drafts
}
class Store {
  list = $state.raw<ChatEntry[]>([])
  private toldCategories = $state.raw<readonly ChatCategory[]>([])
  private asking = $state.raw<readonly Recategorise[]>([])
  readonly categories = $derived(this.asking.reduce((now, make) => make(now), this.toldCategories))
  ready = $state(false)
  blocked = $state.raw<readonly Who[]>([])
  readonly files: ChatFiles
  private hidden = new Set<Who>()
  private readonly seen: Seen = seenBy((who) => this.hidden.has(who))
  private here: Here | null = null
  private account: string | null = null
  private wanted: string | null = null
  private followed = false
  private readonly held = new Map<string, Drafts>()
  private readonly views = new Map<string, { view: View; holds: number }>()
  private readonly people = new Once<ChatMember[]>()
  private readonly listeners = new Set<() => void>()
  private readonly arrivals = new Set<(chat: string, messages: readonly Message[]) => void>()
  private readonly namings = new Set<() => void>()
  private readonly sends = new Set<() => void>()
  private readonly heardSends = createSubscriber((hear) => {
    this.sends.add(hear)
    return () => this.sends.delete(hear)
  })
  constructor(private readonly on: Grounds) {
    this.files = new ChatFiles(on.server, () => on.me())
  }
  get accountId(): string | null {
    return this.account
  }
  get me(): Who | null {
    return this.on.me()
  }
  get pointed(): Pointed | null {
    return this.here?.pointed ?? null
  }
  private get started(): Here {
    if (!this.here) throw new Error('chats have not started')
    return this.here
  }
  get drafts(): Drafts {
    return this.started.drafts
  }
  readonly placesHeard = {
    seen: (root: string | null, paths: readonly string[]) => this.pointed?.seen(root, paths),
    moved: async (from: string | null, to: string | null) => {
      if (from !== null && to !== null) ownPointersHere()?.moved(from, to)
      await this.pointed?.moved(from, to)
    },
    folderMoved: (from: string, to: string) => ownPointersHere()?.moved(from, to),
    lookAgain: () => this.pointed?.look(),
  }
  async start(id: string | null): Promise<void> {
    this.wanted = id
    if (id === this.account) return
    this.stop()
    if (!id) return
    const user = this.me?.startsWith('user:') === true
    const cache = await this.on.cache(id, user)
    const where = await this.on.places()
    if (this.wanted !== id || this.account !== null) return
    this.account = id
    if (where && !this.followed) where.follow(this.placesHeard)
    this.followed ||= where !== null
    const engine = new ChatEngine(
      cache,
      remoteFor(this.on, id, (listed) => {
        if (this.account !== id) return
        if (listed.categories) this.toldCategories = listed.categories
        void import('./deleting').then(({ endOwed }) => endOwed(listed.chats))
      }),
      () => this.me,
    )
    await engine.load().catch(() => undefined)
    await heldFiles.read(id)
    const kept = await cache.drafts().catch(() => null)
    if (this.account !== id) return
    heldFiles.stand(engine.rows)
    const drafts = this.held.get(id) ?? new Drafts(cache)
    this.held.set(id, drafts)
    if (kept) drafts.read(kept)
    for (const { chat } of kept ?? []) if (where?.retired(chat)) drafts.keep(chat, '')
    const refresh = () => engine.refresh().catch(() => false)
    const row = (chat: string) => (engine.lists(chat) ? engine.rowOf(chat) : null)
    const draw = () => this.drawList()
    const counts = new Counts(cache, { row, draw, me: () => this.me, hidden: () => this.hidden })
    const pointed = where && new Pointed(where, ownPointersOf(id), { row, refresh, draw })
    const here: Here = { engine, cache, counts, pointed, drafts }
    this.here = here
    this.takeBlocks(keptBlocks(id), false)
    unawaited(this.loadBlocks())
    engine.listen((change) => {
      if (this.here !== here) return
      if (change.t === 'outbox') {
        heldFiles.stand(engine.rows, change.went)
        for (const hear of this.sends) hear()
      }
      if (change.t === 'messages') {
        counts.again(change.chat)
        const arrived = change.arrived.filter((one) => !this.hidden.has(one.author))
        if (arrived.length) for (const hear of this.arrivals) hear(change.chat, arrived)
        const { me } = this
        if (me && change.kept.some((one) => one.message.mentions.includes(me))) for (const hear of this.namings) hear()
      } else this.drawList()
    })
    this.drawList()
    unawaited(engine.flushAll().catch(() => undefined))
    unawaited(import('./voice').then((voice) => voice.finishLeft(id)))
    await refresh()
    if (this.here !== here) return
    this.ready = true
    await pointed?.look()
  }
  async forget(accountGone = false): Promise<void> {
    const cache = this.here?.cache
    const who = this.wanted
    if (accountGone && who) {
      this.held.get(who)?.letGo()
      this.held.delete(who)
      heldFiles.forget(who)
      unawaited(import('./voice').then((voice) => voice.dropLeft(who)))
    }
    const saved = this.here?.drafts.save()
    this.wanted = null
    this.stop()
    this.files.forget(true)
    await saved
    if (cache) await leave(cache, accountGone).catch(() => undefined)
  }
  private stop(): void {
    void this.here?.drafts.save()
    for (const held of [...this.views.values()]) {
      held.holds = 1
      held.view.close()
    }
    this.views.clear()
    this.here?.pointed?.stop()
    this.here?.engine.stop()
    this.here = null
    this.account = null
    this.blocked = []
    this.hidden = new Set()
    forgetMoves()
    this.people.forget()
    this.files.forget(false)
    this.list = []
    this.toldCategories = []
    this.ready = false
  }
  async reconnected(): Promise<void> {
    const engine = this.here?.engine
    if (!engine) return
    unawaited(this.loadBlocks())
    await engine.flushAll()
    for (let wait = HEARD_FIRST; this.here?.engine === engine && wait <= HEARD_LAST; wait *= 2) {
      if (await engine.refresh()) return
      await waited(wait)
    }
  }
  poked(said: unknown): void {
    const poke = chatPokeOf(said)
    if (poke) this.here?.engine.poked(poke)
  }
  watch(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  heard(listener: (chat: string, messages: readonly Message[]) => void): () => void {
    this.arrivals.add(listener)
    return () => this.arrivals.delete(listener)
  }
  named(listener: () => void): () => void {
    this.namings.add(listener)
    return () => this.namings.delete(listener)
  }
  entry(chat: string): ChatEntry | null {
    return this.list.find((one) => one.id === chat) ?? null
  }
  async message(chat: string, id: string): Promise<Message | null> {
    const kept = await this.here?.cache.messages(chat, [id]).catch(() => [])
    const found = kept?.[0]?.message
    return found ? this.seen(found) : null
  }
  hides(who: Who | null): boolean {
    return who !== null && this.hidden.has(who)
  }
  private takeBlocks(blocked: readonly Who[], recopy = true): void {
    if (blocked.length === this.blocked.length && blocked.every((who) => this.hidden.has(who))) return
    this.blocked = [...blocked]
    this.hidden = new Set(blocked)
    if (this.account) amend(`${BLOCKED}:${this.account}`, () => blocked)
    for (const held of this.views.values()) held.view.seenAgain()
    this.here?.counts.clear()
    this.drawList()
    if (recopy) void this.here?.engine.recopy().catch(() => undefined)
  }
  private async loadBlocks(): Promise<void> {
    const { here, blocked } = this
    const said = await this.on.server.listBlocks().catch(() => null)
    if (!said || this.here !== here) return
    if (this.blocked === blocked) this.takeBlocks(said)
    else await this.loadBlocks()
  }
  private async changeBlock(who: Who, on: boolean, asked: Promise<boolean>): Promise<boolean> {
    const { here } = this
    const done = await asked.catch(() => false)
    const others = this.blocked.filter((one) => one !== who)
    if (done && this.here === here) this.takeBlocks(on ? [...others, who] : others)
    return done
  }
  async block(who: Who): Promise<boolean> {
    if (who === this.me || this.hidden.has(who)) return this.hidden.has(who)
    return this.changeBlock(who, true, this.on.server.putBlock(who))
  }
  async unblock(who: Who): Promise<boolean> {
    return !this.hidden.has(who) || this.changeBlock(who, false, this.on.server.dropBlock(who))
  }
  report(chat: string, about: { message?: string; who?: Who }, reason: string): Promise<boolean> {
    return this.on.server.sendReport(chat, { ...about, reason }).catch(() => false)
  }
  async markRead(chat: string, seq: number): Promise<void> {
    const engine = this.here?.engine
    if (engine?.readTo(chat, seq)) await engine.tellRead(chat, seq, false).catch(() => false)
  }
  private drawList(): void {
    if (!this.here) return
    const { engine, counts, pointed } = this.here
    const entries: ChatEntry[] = []
    for (const { id, seq } of engine.chats.values()) {
      const row = engine.rowOf(id)
      if (!row) continue
      const place = pointed?.at(id) ?? null
      const behind = row.lastSeq > row.readSeq && row.lastBy !== this.me && !this.hides(row.lastBy)
      entries.push({
        ...row,
        role: pointed && !place ? 'read' : row.role,
        root: place?.root ?? pointed?.where.rootOf(row.space) ?? null,
        path: place?.path ?? null,
        file: row.file ?? null,
        name: place ? chatName(place.path) : (row.name ?? null),
        unread: Math.max(counts.unread(row), behind && seq < row.lastSeq ? 1 : 0),
        category: row.category ?? null,
        place: row.place ?? null,
      })
    }
    entries.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
    const before = new Map(this.list.map((one) => [one.id, one.members]))
    this.list = pointed ? entries.filter((one) => one.path !== null || engine.holdsWords(one.id)) : entries
    for (const one of entries) {
      const was = before.get(one.id)
      if (was === undefined || was === one.members) continue
      this.people.forget((chat) => chat === one.id)
      this.views.get(one.id)?.view.relist()
    }
    for (const listener of this.listeners) listener()
    pointed?.drawn(entries.some(({ id, path }) => !path && engine.lists(id) && !pointed.left(id)))
  }
  private async changeRow(chat: string, change: RowChange['change']): Promise<void> {
    await this.here?.engine.changeRow(chat, { kind: 'row', id: newId(), change })
  }
  open(chat: string): View {
    const held = this.views.get(chat)
    if (held) {
      held.holds += 1
      return held.view
    }
    const view = new View(chat, this.host())
    this.views.set(chat, { view, holds: 1 })
    void view.open().catch(() => undefined)
    if (this.entry(chat)) this.here?.counts.again(chat)
    return view
  }
  private host(): Host {
    const { engine, cache } = this.started
    return {
      engine,
      cache,
      me: () => this.me ?? 'user:nobody',
      entry: (chat) => this.entry(chat),
      live: (chat, since, heard) => this.on.server.live(chat, since, heard),
      members: (chat) => this.members(chat),
      scheduled: (chat) => this.scheduled(chat),
      profile: (chat, who) => {
        if (!who.startsWith('user:')) return
        void import('../../accounts/src/api').then(({ people }) =>
          people.refresh(who.slice(5), this.entry(chat)?.space),
        )
        this.people.forget()
      },
      seen: this.seen,
      release: (chat) => {
        const held = this.views.get(chat)
        if (held && --held.holds > 0) return false
        this.views.delete(chat)
        return true
      },
    }
  }
  private outboxOf(as: string | null): ChatEngine {
    if (!this.here || as !== this.account) throw new OtherAccount()
    return this.here.engine
  }
  private async send(chat: string, event: Event, as: string | null, from?: string, holds?: string[]): Promise<void> {
    const engine = this.outboxOf(as)
    const queued = () => engine.queue(chat, event, from, holds)
    await (from === undefined ? queued() : this.drafts.hand(from, queued))
  }
  private postOf(draft: Draft): Post {
    const { body, message = newId(), parent, quote, poll, preview, via } = draft
    const files = draft.files?.map((one) => one.ref) ?? draft.sent
    return {
      kind: 'post',
      id: message,
      message,
      body,
      ...(parent ? { parent } : {}),
      ...(quote ? { quote } : {}),
      ...(files?.length ? { files: files.slice(0, MOST_FILES) } : {}),
      ...(poll ? { poll } : {}),
      ...(preview ? { preview } : {}),
      ...(via ? { via } : {}),
      ...(parent && draft.alsoToChat ? { alsoToChat: true } : {}),
    }
  }
  private async written(chat: string, draft: Draft, eventOf: (post: Post) => Event): Promise<string> {
    const post = this.postOf(draft)
    const holds = draft.files?.slice(0, MOST_FILES).map((one) => one.id)
    await this.send(chat, eventOf(post), draft.account, draft.from, holds)
    return post.message
  }
  post(chat: string, draft: Draft): Promise<string> {
    return this.written(chat, draft, (post) => post)
  }
  schedule(chat: string, draft: Draft, sendAt: number): Promise<string> {
    return this.written(chat, draft, (post) => ({ kind: 'schedule', id: newId(), sendAt, post }))
  }
  answer(chat: string, draft: Draft): Promise<boolean> {
    return this.post(chat, draft).then(
      () => true,
      (error: unknown) => {
        const { account: as, body, parent } = draft
        this.held.get(as ?? '')?.offer(chat, body, parent ? { parent } : {})
        unlessOtherAccount(error)
        return false
      },
    )
  }
  scheduled(chat: string): Promise<Scheduled[] | null> {
    return this.on.server.scheduledOf(chat)
  }
  edit(chat: string, message: string, body: string, as: string | null): Promise<void> {
    return this.send(chat, { kind: 'edit', id: newId(), target: message, body }, as, editKeyOf(chat, message))
  }
  async remove(chat: string, message: string, as: string | null, back = false): Promise<void> {
    await this.outboxOf(as).takeBack(chat, { kind: 'delete', id: newId(), target: message }, back)
  }
  react(chat: string, message: string, emoji: string, on: boolean, as: string | null): Promise<void> {
    return this.send(chat, { kind: 'react', id: newId(), target: message, emoji, on }, as)
  }
  pin(chat: string, message: string, on: boolean, as: string | null): Promise<void> {
    return this.send(chat, { kind: 'pin', id: newId(), target: message, on }, as)
  }
  vote(chat: string, message: string, answers: number[], close: boolean, as: string | null): Promise<void> {
    return this.send(chat, { kind: 'vote', id: newId(), target: message, answers, ...(close ? { close } : {}) }, as)
  }
  setMeta(chat: string, meta: Partial<Meta>, as: string | null): Promise<void> {
    return this.send(chat, { kind: 'meta', id: newId(), ...meta }, as)
  }
  async unsend(chat: string): Promise<string | null> {
    const { me, here, account: as } = this
    if (!here || !me) return null
    const now = Date.now()
    const waiting = here.engine
      .pending(chat)
      .filter((row) => row.event.kind === 'post' && now - row.madeAt <= UNSEND_WITHIN)
      .at(-1)
    if (waiting?.event.kind === 'post') {
      const { body, message } = waiting.event
      await this.remove(chat, message, as, true)
      return body
    }
    const last = (await here.cache.window({ chat, limit: 20 }))
      .map((one) => one.message)
      .filter((one) => one.author === me && !one.deleted && now - one.at <= UNSEND_WITHIN)
      .at(-1)
    if (!last || as !== this.account) return null
    await this.remove(chat, last.id, as)
    return last.body
  }
  owes(message: string): boolean {
    this.heardSends()
    return this.here?.engine.owes(message) ?? true
  }
  async retry(chat: string, message: string): Promise<void> {
    await this.here?.engine.retry(chat, message)
  }
  async discard(chat: string, message: string): Promise<void> {
    await this.here?.engine.discard(chat, message)
    this.relisted()
  }
  notifyFor(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<void> {
    return this.changeRow(chat, { notify, mutedUntil })
  }
  async members(chat: string): Promise<ChatMember[]> {
    return (await this.people.get(chat, () => this.on.server.membersOf(chat))) ?? []
  }
  private hits(found: readonly Hit[]): Hit[] {
    return found.flatMap(({ chat, message }) => {
      const seen = this.seen(message)
      return seen ? [{ chat, message: seen }] : []
    })
  }
  async search(query: string, chat?: string): Promise<Hit[] | null> {
    const { me, list, here } = this
    if (!here || !me) return null
    const members = (id: string) => this.members(id)
    const asked: Promise<Hit[] | null> = isNative
      ? searchCopy(here.cache, query, { chat, list, me, myName: account.name, members })
      : this.on.server.searchOnAccount(query, chat)
    const found = await asked.catch(() => null)
    return found && this.hits(found).slice(0, 100)
  }
  async linking(names: readonly string[]): Promise<Hit[]> {
    return this.here ? this.hits(await linksTo(this.here.cache, names)) : []
  }
  async history(chat: string, ask: HistoryAsk): Promise<Message[]> {
    if (!this.here) return []
    const { engine, cache } = this.here
    await engine.sync(chat).catch(() => undefined)
    const { around: id, parent, ...where } = ask
    const found = id === undefined ? undefined : (await cache.messages(chat, [id]))[0]?.message
    if (id !== undefined && !found) return []
    const replies = parent ?? (found && !isMain(found) ? found.parent : undefined)
    const kept = await cache.window({
      ...where,
      chat,
      limit: Math.max(1, ask.limit),
      ...(replies === undefined ? {} : { parent: replies }),
      ...(found ? { around: found.seq } : {}),
    })
    return kept.flatMap((one) => this.seen(one.message) ?? [])
  }
  private async remoteNote(path: string): Promise<{ space: string; note: string } | null> {
    const where = await this.on.places()
    const root = where?.rootHolding(path)
    const space = root ? (where?.remoteOf(root) ?? null) : null
    const note = where?.noteId(path)
    return space && note ? { space, note } : null
  }
  async noteReach(chat: string, path: string) {
    const at = await this.remoteNote(path)
    const reach = at ? await this.on.server.noteReachOf(chat, at.space, at.note) : null
    return reach && neverShared(path) ? { ...reach, share: false } : reach
  }
  async shareNote(chat: string, path: string): Promise<boolean> {
    if (neverShared(path)) return false
    const at = await this.remoteNote(path)
    return at ? await this.on.server.shareNote(chat, at.space, at.note) : false
  }
  async make(folder: string, name: string, category: string | null = null): Promise<string | null> {
    const place = await (await this.on.places())?.make(folder, name, category)
    if (!place) return null
    await this.pointed?.made(place)
    await this.here?.engine.refresh()
    const chat = category ? await this.chatAt(place.path) : null
    if (chat) await this.madeFor(chat, category)
    return place.path
  }
  async madeFor(chat: string, category: string | null): Promise<void> {
    if (category && this.entry(chat)?.category !== category) await this.fileChat(chat, category, null)
  }
  async chatAt(path: string): Promise<string | null> {
    return (await (await this.on.places())?.read(path)) ?? null
  }
  async makeCategory(space: string, name: string): Promise<string | null> {
    const { here } = this
    const made = await this.on.server.makeCategory(space, name).catch(() => null)
    if (made && this.here === here)
      this.toldCategories = [...this.toldCategories.filter((one) => one.id !== made.id), made]
    return made?.id ?? null
  }
  private async recategorise(make: Recategorise, asked: Promise<boolean>): Promise<boolean> {
    this.asking = [...this.asking, make]
    const done = await asked.catch(() => false)
    if (done) this.toldCategories = make(this.toldCategories)
    this.asking = this.asking.filter((one) => one !== make)
    this.relisted()
    return done
  }
  changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean> {
    return this.recategorise(
      (now) => now.map((one) => (one.id === id ? { ...one, ...change } : one)),
      this.on.server.changeCategory(id, change),
    )
  }
  dropCategory(id: string): Promise<boolean> {
    return this.recategorise((now) => now.filter((one) => one.id !== id), this.on.server.dropCategory(id))
  }
  fileChat(chat: string, category: string | null, place: number | null): Promise<void> {
    return this.changeRow(chat, { category, place })
  }
  relisted(): void {
    void this.here?.engine.refresh().catch(() => false)
  }
}
export type ChatsStore = Store
export const storeOn = (on: Grounds): ChatsStore => new Store(on)
export const chats = storeOn(onAccount)
