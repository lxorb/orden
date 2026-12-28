import { createSubscriber } from 'svelte/reactivity'
import type { Event, Kept, Message, Notify, Post, Who } from '@orden/chats'
import { type Seen, seenBy } from '@orden/chats/hidden'
import { ulid } from '@orden/chats/ids'
import { MOST_BODY, MOST_FILES, UNSEND_WITHIN } from '@orden/chats/limits'
import { categoryNameOf, type ChatCategory, chatPokeOf, isWho } from '@orden/chats/wire'
import { unawaited, untilLoaded } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import type { Departures } from '../../departures/src/api'
import { isNative, amend, found, log, stored } from '../../platform/src/api'
import { type ChatCache, isMain, type RowChange } from './cache'
import { Counts } from './counts'
import { BLOCKED, departures } from './departures'
import { Drafts, type Leaving } from './drafts'
import { ChatEngine } from './engine'
import { ChatFiles } from './files.svelte'
import { heldFiles } from './held-files.svelte'
import { Once } from './once'
import { overlay } from './overlay'
import { forgetMoves, ownPointersHere, ownPointersOf } from './places'
import { Pointed } from './pointed'
import { chatName } from './pointers'
import { chatsAsked, linksTo, MOST_HITS, searchCopy, withMore } from './search'
import { type Grounds, onAccount, remoteFor } from './server'
import {
  type Act,
  type ChatEntry,
  type ChatMember,
  type Draft,
  editKeyOf,
  type HistoryAsk,
  type Hit,
  OtherAccount,
  type Scheduled,
} from './shapes'
import { type Host, View } from './view.svelte'

const ASKED_AT_ONCE = 8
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
  constructor(
    private readonly on: Grounds,
    private readonly departures: Departures | null,
  ) {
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
    folderMoved: (from: string, to: string) => {
      ownPointersHere()?.moved(from, to)
      this.pointed?.changed()
    },
    lookAgain: () => this.pointed?.look(),
  }
  async start(id: string | null): Promise<void> {
    this.wanted = id
    if (id === this.account) return
    this.stop()
    if (!id) return
    const user = this.me?.startsWith('user:') === true
    await this.departures?.arrives(id)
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
        void untilLoaded(() => import('./deleting')).then(({ endOwed }) => endOwed(listed.chats))
      }),
      () => this.me,
    )
    const stood = keptBlocks(id)
    const tried = (read: () => Promise<void>) =>
      read().then(
        () => true,
        (error: unknown) => {
          log('warn', `chats: what waits on this device could not be read: ${String(error)}`)
          return null
        },
      )
    const readWords = () => engine.load(stood)
    const readFiles = () => heldFiles.read(id)
    heldFiles.close(id)
    const words = await tried(readWords)
    const files = words && (await tried(readFiles))
    if (this.account !== id) return
    const drafts = this.held.get(id) ?? new Drafts(cache, (chat) => where?.retired(chat) === true)
    this.held.set(id, drafts)
    await drafts.read()
    if (this.account !== id) return
    heldFiles.stand(engine.rows)
    const refresh = () => engine.refresh().catch(() => false)
    const row = (chat: string) => (engine.lists(chat) ? engine.rowOf(chat) : null)
    const draw = () => this.drawList()
    const counts = new Counts(cache, { row, draw, me: () => this.me, hidden: () => this.hidden })
    const pointed = where && new Pointed(where, ownPointersOf(id), { row, refresh, draw })
    const here: Here = { engine, cache, counts, pointed, drafts }
    this.here = here
    engine.listen((change) => {
      if (this.here !== here) return
      if (change.t === 'blocked') this.takeBlocks(change.blocked)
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
    engine.standUnder(stood)
    this.drawList()
    const quietly = (run: Promise<void>) => unawaited(run.catch(() => undefined))
    const later = async (read: () => Promise<void>, then: () => Promise<void>) => {
      if (await found(() => (this.here === here ? tried(read) : false))) quietly(then())
    }
    const resume = async () => {
      if (words) quietly(engine.flushAll())
      else await later(readWords, () => this.reconnected())
      if (!files) await later(readFiles, () => engine.flushAll())
    }
    unawaited(resume())
    unawaited(untilLoaded(() => import('./voice')).then((voice) => voice.finishLeft(id)))
    await refresh()
    if (this.here !== here) return
    this.ready = true
    await pointed?.look()
  }
  async forget(accountGone = false): Promise<void> {
    const who = this.wanted
    if (accountGone && who) {
      this.held.get(who)?.letGo()
      this.held.delete(who)
      heldFiles.close(who)
    }
    const saved = this.here?.drafts.save()
    this.wanted = null
    this.stop()
    this.files.forget(true)
    await saved
    await this.departures?.settle()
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
    await engine?.flushAll()
    await engine?.refresh()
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
  private takeBlocks(blocked: readonly Who[]): void {
    this.blocked = blocked
    this.hidden = new Set(blocked)
    if (this.account) amend(`${BLOCKED}:${this.account}`, () => blocked)
    for (const held of this.views.values()) held.view.seenAgain()
    this.here?.counts.clear()
  }
  private async changeBlock(who: Who, on: boolean, asked: Promise<boolean>): Promise<boolean> {
    const { here } = this
    const done = await asked.catch(() => false)
    const others = this.blocked.filter((one) => one !== who)
    if (done && this.here === here) here?.engine.standUnder(on ? [...others, who] : others)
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
  async markRead(chat: string, seq: number): Promise<boolean> {
    return (await this.here?.engine.readTo(chat, seq).catch(() => false)) ?? false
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
    const stands = (one: ChatEntry) => (pointed ? one.path !== null : one.file !== null || one.lastSeq > 0)
    this.list = entries.filter((one) => stands(one) || engine.holdsWords(one.id))
    for (const one of entries) {
      const was = before.get(one.id)
      if (was === undefined || was === one.members) continue
      this.people.forget((chat) => chat === one.id)
      this.views.get(one.id)?.view.relist()
    }
    for (const listener of this.listeners) listener()
    const missing = entries.filter(({ id, path }) => !path && engine.lists(id) && !pointed?.left(id))
    pointed?.drawn(new Set(missing.map((one) => one.space)))
  }
  private async changeRow(chat: string, change: RowChange['change']): Promise<void> {
    await this.here?.engine.changeRow(chat, () => change)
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
      members: (chat) => this.membersOf(chat),
      scheduled: (chat) => this.scheduled(chat),
      profile: (chat, who) => {
        if (!who.startsWith('user:')) return
        void untilLoaded(() => import('../../profiles/src/api')).then(({ people }) =>
          people.refresh({ ids: [who.slice(5)], space: this.entry(chat)?.space }),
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
    if (event.kind === 'delete') return engine.takeBack(chat, event)
    const queued = (draft?: Leaving) => engine.queue(chat, event, draft, holds)
    await (from === undefined ? queued() : this.drafts.hand(from, queued))
  }
  async write(chat: string, act: Act, as: string | null): Promise<boolean> {
    const from = act.kind === 'edit' ? editKeyOf(chat, act.target) : undefined
    try {
      if (act.kind === 'post') await this.post(chat, { ...act, account: as })
      else await this.send(chat, { ...act, id: newId() }, as, from)
      return true
    } catch (error) {
      if (error instanceof OtherAccount) return false
      throw error
    }
  }
  async post(chat: string, draft: Draft): Promise<string> {
    const { body, message = newId(), parent, quote, poll, preview, via, sendAt } = draft
    const files = draft.files?.map((one) => one.ref) ?? draft.sent
    const holds = draft.files?.slice(0, MOST_FILES).map((one) => one.id)
    const post: Post = {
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
    const event: Event = sendAt === undefined ? post : { kind: 'schedule', id: newId(), sendAt, post }
    await this.send(chat, event, draft.account, draft.from, holds)
    return message
  }
  async answer(chat: string, draft: Draft & { message: string }): Promise<boolean> {
    const { account: as, body, parent } = draft
    const mine = as === this.account
    if (mine && !this.ready) return false
    if (mine && body.length <= MOST_BODY) return !!(await this.post(chat, draft))
    const drafts = this.held.get(as ?? '')
    drafts?.offer(chat, body, parent ? { parent } : {})
    return drafts !== undefined
  }
  scheduled(chat: string): Promise<Scheduled[] | null> {
    return this.on.server.scheduledOf(chat)
  }
  async unsend(chat: string, parent?: string): Promise<void> {
    const { me, here } = this
    if (!here || !me) return
    const { drafts, engine, cache } = here
    const since = Date.now() - UNSEND_WITHIN
    const listed = parent ? (one: Message) => one.parent === parent : isMain
    await engine.unsend(chat, async () => {
      const placed = await cache.window({ chat, limit: 20, ...(parent ? { parent } : {}) })
      const { messages, pending } = overlay(placed, engine.pending(chat), me, listed)
      const last = [...messages, ...pending]
        .filter((one) => one.author === me && !one.deleted && one.at >= since)
        .at(-1)
      if (!last || this.here !== here) return null
      return {
        event: { kind: 'delete', id: newId(), target: last.id },
        also: last.body ? [drafts.regained(chat, last.body, parent)] : [],
      }
    })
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
    return (await this.membersOf(chat)) ?? []
  }
  private membersOf(chat: string): Promise<ChatMember[] | null> {
    return this.people.get(chat, () => this.on.server.membersOf(chat))
  }
  private hits(found: readonly Hit[]): Hit[] {
    return found.flatMap(({ chat, message }) => {
      const seen = this.seen(message)
      return seen ? [{ chat, message: seen }] : []
    })
  }
  async search(query: string, chat?: string, early?: (held: Hit[]) => boolean): Promise<Hit[] | null> {
    const { me, list, here } = this
    if (!here || !me) return null
    const onAccount = (id?: string) => this.on.server.searchOnAccount(query, id).catch(() => null)
    const newest = (found: readonly Hit[]) =>
      this.hits(found)
        .sort((a, b) => b.message.at - a.message.at)
        .slice(0, MOST_HITS)
    if (!isNative) {
      const found = await onAccount(chat)
      return found && newest(found)
    }
    const chats = chat ? [chat] : chatsAsked(query, list)
    const within = { chats, list, me, myName: account.name, members: (id: string) => this.members(id) }
    let found = await searchCopy(here.cache, query, within).catch(() => null)
    if (!found) return null
    const parts = chats.filter((id) => !here.engine.holds(id))
    while (parts.length && early?.(newest(found)) !== false) {
      const asked = await Promise.all(parts.splice(0, ASKED_AT_ONCE).map(onAccount))
      found = withMore(
        found,
        asked.flatMap((one) => one ?? []),
      )
    }
    return newest(found)
  }
  async linking(names: readonly string[]): Promise<Hit[]> {
    return this.here ? this.hits(await linksTo(this.here.cache, names)) : []
  }
  async history(chat: string, ask: HistoryAsk): Promise<Message[]> {
    if (!this.here) return []
    const { engine, cache } = this.here
    await engine.sync(chat).catch(() => undefined)
    const { around: id, parent, ...where } = ask
    const one = async (message: string) => {
      const held = () => cache.messages(chat, [message])
      return (await engine.reach(chat, held, (some) => some.length > 0)).rows[0]?.message
    }
    const found = id === undefined ? undefined : await one(id)
    if (id !== undefined && !found) return []
    const replies = parent ?? (found && !isMain(found) ? found.parent : undefined)
    if (replies !== undefined) await one(replies)
    const limit = Math.max(1, ask.limit)
    const window = {
      ...where,
      chat,
      limit,
      ...(replies === undefined ? {} : { parent: replies }),
      ...(found ? { around: found.seq } : {}),
    }
    const enough = (some: readonly Kept[]) =>
      replies !== undefined ||
      where.after !== undefined ||
      (found ? some.filter((kept) => kept.message.seq < found.seq).length >= limit >> 1 : some.length >= limit)
    const { rows } = await engine.reach(chat, () => cache.window(window), enough)
    return rows.flatMap((kept) => this.seen(kept.message) ?? [])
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
    const had = new Set(this.toldCategories.map((one) => one.id))
    const made = await this.on.server.makeCategory(space, name).catch(() => null)
    if (made && this.here === here)
      this.toldCategories = [...this.toldCategories.filter((one) => one.id !== made.id), made]
    if (!made) await here?.engine.refresh().catch(() => false)
    const heard = (one: ChatCategory) => !had.has(one.id) && one.space === space && one.name === categoryNameOf(name)
    return (made ?? this.toldCategories.find(heard))?.id ?? null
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
export const storeOn = (on: Grounds): ChatsStore => new Store(on, null)
export const chats = new Store(onAccount, departures)
