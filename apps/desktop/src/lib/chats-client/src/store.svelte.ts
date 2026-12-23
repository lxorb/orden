import {
  type Event,
  type FileRef,
  type Message,
  type Meta,
  mentionsIn,
  type Notify,
  type Post,
  type Who,
} from '@orden/chats'
import { type Seen, seenBy } from '@orden/chats/hidden'
import { ulid } from '@orden/chats/ids'
import { MOST_FILES, UNSEND_WITHIN } from '@orden/chats/limits'
import { type ChatCategory, type ChatRow, chatPokeOf, isWho } from '@orden/chats/wire'
import { unawaited } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { isNative, keepJson, stored, waited } from '../../platform/src/api'
import { type ChatCache, isMain, leave } from './cache'
import { Counts } from './counts'
import { Drafts } from './drafts'
import { ChatEngine } from './engine'
import { ChatFiles } from './files.svelte'
import { heldFiles } from './held-files.svelte'
import { Once } from './once'
import { forgetMoves, ownMoved, startedFor } from './places'
import { Pointed } from './pointed'
import { chatName } from './pointers'
import { linksTo, searchCopy } from './search'
import { type Grounds, onAccount, remoteFor } from './server'
import {
  type ChatEntry,
  type ChatMember,
  type Draft,
  draftKeyOf,
  type HistoryAsk,
  type Hit,
  joined,
  OtherAccount,
  postedIn,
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
interface Here {
  readonly engine: ChatEngine
  readonly cache: ChatCache
  readonly counts: Counts
  readonly pointed: Pointed | null
}
class Store {
  list = $state.raw<ChatEntry[]>([])
  categories = $state.raw<readonly ChatCategory[]>([])
  ready = $state(false)
  blocked = $state.raw<readonly Who[]>([])
  readonly drafts = new Drafts(() => this.here?.cache ?? null)
  readonly files: ChatFiles
  private hidden = new Set<Who>()
  private readonly seen: Seen = seenBy((who) => this.hidden.has(who))
  private here: Here | null = null
  private account: string | null = null
  private wanted: string | null = null
  private followed = false
  private readonly held = new Set<string>()
  private readonly views = new Map<string, { view: View; holds: number }>()
  private readonly people = new Once<ChatMember[]>()
  private readonly listeners = new Set<() => void>()
  private readonly arrivals = new Set<(chat: string, messages: readonly Message[]) => void>()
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
  readonly placesHeard = {
    seen: (root: string | null, paths: readonly string[]) => this.pointed?.seen(root, paths),
    moved: async (from: string | null, to: string | null) => {
      if (from !== null && to !== null) ownMoved(from, to)
      await this.pointed?.moved(from, to)
    },
    folderMoved: ownMoved,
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
    startedFor(id)
    if (user) this.held.add(id)
    if (where && !this.followed) where.follow(this.placesHeard)
    this.followed ||= where !== null
    const engine = new ChatEngine(
      cache,
      remoteFor(this.on, id, (listed) => {
        if (this.account !== id) return
        if (listed.categories) this.categories = listed.categories
        void import('./deleting').then(({ endOwed }) => endOwed(listed.chats))
      }),
      () => this.me,
    )
    await engine.load().catch(() => undefined)
    await heldFiles.read(id)
    if (this.account !== id) return
    heldFiles.takeBack(id, (message) => !engine.owes(message))
    const refresh = () => engine.refresh().catch(() => false)
    const row = (chat: string) => engine.chats.get(chat)?.row ?? null
    const draw = () => this.drawList()
    const counts = new Counts(cache, { row, draw, me: () => this.me, hidden: () => this.hidden })
    const pointed = where && new Pointed(where, { row, refresh, draw })
    const here: Here = { engine, cache, counts, pointed }
    this.here = here
    this.takeBlocks(keptBlocks(id), false)
    unawaited(this.loadBlocks())
    const kept = await cache.drafts().catch(() => [])
    const retired = kept.filter((one) => where?.retired(one.chat))
    if (retired.length) {
      void cache.write(retired.map((one) => ({ t: 'undraft', chat: one.chat }))).catch(() => undefined)
    }
    this.drafts.read(kept.filter((one) => !retired.includes(one)))
    engine.listen((change) => {
      if (this.here !== here) return
      if (change.t === 'messages') {
        counts.again(change.chat)
        const arrived = change.arrived.filter((one) => !this.hidden.has(one.author))
        if (arrived.length) for (const hear of this.arrivals) hear(change.chat, arrived)
      }
      if (change.t === 'outbox') {
        const over = change.over?.map(postedIn) ?? []
        heldFiles.letGo((one) => one.message !== null && over.includes(one.message))
      }
      if (change.t === 'list') this.drawList()
    })
    this.drawList()
    engine.flushAll().catch(() => undefined)
    await refresh()
    if (this.here !== here) return
    this.ready = true
    await pointed?.look()
  }
  async forget(accountGone = false): Promise<void> {
    const cache = this.here?.cache
    const who = this.wanted
    if (accountGone && who) {
      this.held.delete(who)
      heldFiles.letGo((one) => one.who === who)
    }
    const saved = this.drafts.save()
    this.wanted = null
    this.stop()
    this.files.forget(true)
    await saved
    if (cache) await leave(cache, accountGone).catch(() => undefined)
  }
  private stop(): void {
    this.drafts.clear()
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
    if (this.account) keepJson(`${BLOCKED}:${this.account}`, this.blocked)
    for (const held of this.views.values()) held.view.seenAgain()
    this.here?.counts.clear()
    this.drawList()
    if (recopy) void this.here?.engine.recopy().catch(() => undefined)
  }
  private async loadBlocks(): Promise<void> {
    const id = this.account
    const said = await this.on.server.listBlocks().catch(() => null)
    if (said && this.account === id) this.takeBlocks(said)
  }
  async block(who: Who): Promise<boolean> {
    if (who === this.me || this.hidden.has(who)) return this.hidden.has(who)
    if (!(await this.on.server.putBlock(who).catch(() => false))) return false
    this.takeBlocks([...this.blocked, who])
    return true
  }
  async unblock(who: Who): Promise<boolean> {
    if (!this.hidden.has(who)) return true
    if (!(await this.on.server.dropBlock(who).catch(() => false))) return false
    this.takeBlocks(this.blocked.filter((one) => one !== who))
    return true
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
    for (const { id, seq, row } of engine.chats.values()) {
      if (!row || pointed?.left(id)) continue
      const place = pointed?.at(id) ?? null
      const behind = row.lastSeq > row.readSeq && row.lastBy !== this.me && !this.hides(row.lastBy)
      entries.push({
        ...row,
        root: place?.root ?? pointed?.where.rootOf(row.space) ?? null,
        path: place?.path ?? null,
        file: row.file ?? null,
        name: place ? chatName(place.path) : pointed ? null : (row.name ?? null),
        unread: Math.max(counts.unread(row), behind && seq < row.lastSeq ? 1 : 0),
        category: row.category ?? null,
        place: row.place ?? null,
      })
    }
    entries.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
    const before = new Map(this.list.map((one) => [one.id, one.members]))
    this.list = pointed ? entries.filter((one) => one.path !== null) : entries
    for (const one of entries) {
      const was = before.get(one.id)
      if (was === undefined || was === one.members) continue
      this.people.forget((chat) => chat === one.id)
      this.views.get(one.id)?.view.relist()
    }
    for (const listener of this.listeners) listener()
    pointed?.drawn(entries.some((one) => !one.path))
  }
  private changeRow(chat: string, change: Partial<ChatRow>): void {
    const held = this.here?.engine.chats.get(chat)
    if (!held?.row) return
    held.row = { ...held.row, ...change }
    this.drawList()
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
    if (!this.here) throw new Error('chats have not started')
    const { engine, cache } = this.here
    return {
      engine,
      cache,
      me: () => this.me ?? 'user:nobody',
      entry: (chat) => this.entry(chat),
      live: (chat, since, heard) => this.on.server.live(chat, since, heard),
      members: (chat) => this.members(chat),
      profile: (who) => {
        if (!who.startsWith('user:')) return
        void import('../../accounts/src/api').then(({ people }) => people.refresh(who.slice(5)))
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
  private async send(chat: string, event: Event): Promise<void> {
    if (!this.here) throw new Error('chats have not started')
    await this.here.engine.queue(chat, event)
  }
  private async postOf(chat: string, draft: Draft): Promise<Post> {
    const { body, message = newId(), parent, quote, files, poll, preview, via } = draft
    const members = await this.members(chat)
    const mentions = mentionsIn(
      body,
      members.map((one) => ({ who: one.who, name: one.name ?? '' })),
    )
    return {
      kind: 'post',
      id: newId(),
      message,
      body,
      ...(parent ? { parent } : {}),
      ...(quote ? { quote } : {}),
      ...(files?.length ? { files: files.slice(0, MOST_FILES) } : {}),
      ...(poll ? { poll } : {}),
      ...(preview ? { preview } : {}),
      ...(via ? { via } : {}),
      ...(parent && draft.alsoToChat ? { alsoToChat: true } : {}),
      ...(mentions.length ? { mentions } : {}),
    }
  }
  private async keepFor(as: string, key: string, words: string): Promise<void> {
    if (!this.held.has(as)) return
    const theirs = await this.on.cache(as, true)
    const before = (await theirs.drafts()).find((one) => one.chat === key)?.text ?? ''
    const text = joined(before, words)
    if (text !== before) await theirs.write([{ t: 'draft', draft: { chat: key, text, at: Date.now() } }])
  }
  private async written(chat: string, draft: Draft, eventOf: (post: Post) => Event): Promise<string> {
    const post = await this.postOf(chat, draft)
    const { account: as, kept, body, parent } = draft
    if (as === null || as !== this.account) {
      if (as !== null && !kept && body) await this.keepFor(as, draftKeyOf(chat, parent), body)
      throw new OtherAccount()
    }
    await this.send(chat, eventOf(post))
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
        unlessOtherAccount(error)
        return false
      },
    )
  }
  async scheduled(chat: string): Promise<Scheduled[]> {
    return (await this.on.server.scheduledOf(chat)) ?? []
  }
  edit(chat: string, message: string, body: string, files?: FileRef[]): Promise<void> {
    return this.send(chat, { kind: 'edit', id: newId(), target: message, body, ...(files ? { files } : {}) })
  }
  async remove(chat: string, message: string): Promise<void> {
    if (!this.here) throw new Error('chats have not started')
    await this.here.engine.takeBack(chat, { kind: 'delete', id: newId(), target: message })
  }
  react(chat: string, message: string, emoji: string, on: boolean, as: string | null): Promise<void> {
    if (as !== this.account) return Promise.reject(new OtherAccount())
    return this.send(chat, { kind: 'react', id: newId(), target: message, emoji, on })
  }
  pin(chat: string, message: string, on: boolean): Promise<void> {
    return this.send(chat, { kind: 'pin', id: newId(), target: message, on })
  }
  vote(chat: string, message: string, answers: number[], close = false): Promise<void> {
    return this.send(chat, { kind: 'vote', id: newId(), target: message, answers, ...(close ? { close } : {}) })
  }
  setMeta(chat: string, meta: Partial<Meta>): Promise<void> {
    return this.send(chat, { kind: 'meta', id: newId(), ...meta })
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
      if (as) heldFiles.takeBack(as, (one) => one === message)
      await this.remove(chat, message)
      return body
    }
    const last = (await here.cache.window({ chat, limit: 20 }))
      .map((one) => one.message)
      .filter((one) => one.author === me && !one.deleted && now - one.at <= UNSEND_WITHIN)
      .at(-1)
    if (!last || as !== this.account) return null
    await this.remove(chat, last.id)
    return last.body
  }
  owes(message: string): boolean {
    return this.here?.engine.owes(message) ?? true
  }
  async retry(chat: string, message: string): Promise<void> {
    const engine = this.here?.engine
    await engine?.retry(engine.rowsAbout(chat, message).map((row) => row.id))
  }
  async discard(chat: string, message: string): Promise<void> {
    await this.here?.engine.discard(chat, message)
  }
  async notifyFor(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<void> {
    if (await this.on.server.putMe(chat, notify, mutedUntil).catch(() => false)) {
      this.changeRow(chat, { notify, mutedUntil })
    }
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
  async search(query: string, chat?: string): Promise<Hit[]> {
    const { me, list, here } = this
    if (!here || !me) return []
    if (!isNative) return this.hits((await this.on.server.searchOnAccount(query, chat)) ?? [])
    const members = (id: string) => this.members(id)
    return this.hits(await searchCopy(here.cache, query, { chat, list, me, myName: account.name, members })).slice(
      0,
      100,
    )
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
  async make(folder: string, name: string): Promise<string | null> {
    const place = await (await this.on.places())?.make(folder, name)
    if (!place) return null
    await this.pointed?.made(place)
    await this.here?.engine.refresh()
    return place.path
  }
  async chatAt(path: string): Promise<string | null> {
    return (await (await this.on.places())?.read(path)) ?? null
  }
  async makeCategory(space: string, name: string): Promise<string | null> {
    const made = await this.on.server.makeCategory(space, name).catch(() => null)
    if (made) this.categories = [...this.categories.filter((one) => one.id !== made.id), made]
    return made?.id ?? null
  }
  async changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean> {
    const before = this.categories.find((one) => one.id === id)
    if (!before) return false
    const show = (now: ChatCategory) => {
      this.categories = this.categories.map((one) => (one.id === id ? now : one))
    }
    show({ ...before, ...change })
    const done = await this.on.server.changeCategory(id, change).catch(() => false)
    if (!done) show(before)
    return done
  }
  async dropCategory(id: string): Promise<boolean> {
    const before = this.categories.filter((one) => one.id === id)
    this.categories = this.categories.filter((one) => one.id !== id)
    const done = await this.on.server.dropCategory(id).catch(() => false)
    if (!done) this.categories = [...this.categories, ...before]
    this.relisted()
    return done
  }
  async fileChat(chat: string, category: string | null, place: number | null): Promise<boolean> {
    const row = this.here?.engine.chats.get(chat)?.row
    this.changeRow(chat, { category, place })
    const done = await this.on.server.fileChat(chat, category, place).catch(() => false)
    if (!done) this.changeRow(chat, { category: row?.category ?? null, place: row?.place ?? null })
    this.relisted()
    return done
  }
  relisted(): void {
    void this.here?.engine.refresh().catch(() => false)
  }
}
export type ChatsStore = Store
export const storeOn = (on: Grounds): ChatsStore => new Store(on)
export const chats = storeOn(onAccount)
