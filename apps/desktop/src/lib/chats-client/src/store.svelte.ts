import {
  type Event,
  type FileRef,
  type Message,
  type Meta,
  mentionsIn,
  type Notify,
  parseSearch,
  type Post,
  type Preview,
  type SearchQuery,
  matches,
  ulid,
  type Who,
} from '@orden/chats'
import { MOST_FILES, UNSEND_WITHIN } from '@orden/chats/limits'
import { type ChatCategory, type ChatList, chatPokeOf, isWho, type Result } from '@orden/chats/wire'
import { account } from '../../accounts/src/api'
import { type ChatPlaces, unawaited } from '@orden/contracts'
import { afterQuiet, inFront, samePath, within, keepJson, stored, isNative, joinPath } from '../../platform/src/api'
import {
  type ChatEntry,
  type ChatMember,
  type Chats,
  type ChatView,
  type Draft,
  type HistoryAsk,
  type Hit,
  joined,
  type Offer,
  OtherAccount,
  postedIn,
  unlessOtherAccount,
  type Scheduled,
  draftKeyOf,
} from './shapes'
import { type ChatCache, isMain, leave } from './cache'
import { KeptCache } from './kept-cache'
import { type Seen, seenBy } from '@orden/chats/hidden'
import { ChatEngine, type Remote } from './engine'
import { heldFiles } from './held-files.svelte'
import * as http from './http'
import { neverShared } from './web-notes'
import { chatName, findPointers, makePointer, type Place, readPointer } from './pointers'
import { places } from './where'
import { forgetMoves, keepOwnPointer, ownPointer, ownPointers, startedFor } from './places'
import { type Host, View } from './view.svelte'
import { dayOf } from './view/when'

const BLOCKED = 'orden:chat-blocked'
const HIDDEN_COUNTED = 500
const WIKILINK = /\[\[([^\]|#^]+)/g
const LOOK_FIRST = 2000
const LOOK_AGAIN = 30_000
const HEARD_FIRST = 500
const HEARD_LAST = 16_000
async function cacheOf(id: string, user: boolean): Promise<ChatCache> {
  return isNative && user ? (await import('./native-cache')).nativeCache(id) : new KeptCache(id)
}
function remoteFor(id: string, heard: (listed: ChatList) => void): Remote {
  const other = () => {
    const now = account.user?.id ?? account.guest?.id ?? null
    return now !== null && now !== id
  }
  return {
    list: async () => {
      if (other()) return null
      const listed = await http.listChats()
      if (listed) heard(listed)
      return listed
    },
    events: (chat, after) => (other() ? Promise.resolve(null) : http.eventsOf(chat, { after })),
    state: (chat, before) => (other() ? Promise.resolve(null) : http.stateOf(chat, before)),
    post: async (chat, events) => {
      const whole: Event[] = []
      const refused: Result[] = []
      for (const event of events) {
        const went = await heldFiles.up(event, other)
        if (went) whole.push(event)
        else if (went === false) refused.push({ id: event.id, refused: 'large' })
      }
      if (other()) return null
      const answer = whole.length ? await http.sendEvents(chat, whole) : { results: [] }
      return answer && answer !== 'gone' ? { results: [...answer.results, ...refused] } : answer
    },
    read: (chat, seq, back) => (other() ? Promise.resolve(false) : http.postRead(chat, seq, back).catch(() => false)),
  }
}
function keptBlocks(id: string): Who[] {
  const kept = stored(`${BLOCKED}:${id}`)
  return Array.isArray(kept) ? kept.filter(isWho) : []
}
function newId(): string {
  return ulid(Date.now(), Math.random)
}
function startOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year ?? 1970, (month ?? 1) - 1, date ?? 1).getTime()
}
class ChatsStore implements Chats {
  list = $state.raw<ChatEntry[]>([])
  categories = $state.raw<readonly ChatCategory[]>([])
  ready = $state(false)
  blocked = $state.raw<readonly Who[]>([])
  private hidden = new Set<Who>()
  private readonly seen: Seen = seenBy((who) => this.hidden.has(who))
  private engine: ChatEngine | null = null
  private cache: ChatCache | null = null
  private account: string | null = null
  private wanted: string | null = null
  private readonly views = new Map<string, { view: View; holds: number }>()
  private places = new Map<string, Place>()
  private readonly gone = new Set<string>()
  private readonly unread = new Map<string, number>()
  private readonly countedAt = new Map<string, number>()
  private readonly drafts = new Map<string, string>()
  private readonly people = new Map<string, Promise<ChatMember[]>>()
  private readonly listeners = new Set<() => void>()
  private readonly arrivals = new Set<(chat: string, messages: readonly Message[]) => void>()
  private looking: (() => void) | null = null
  private lookWait = LOOK_FIRST
  private missing = false
  private where: ChatPlaces | null = null
  private stops: (() => void)[] = []
  get accountId(): string | null {
    return this.account
  }
  get me(): Who | null {
    if (account.user) return `user:${account.user.id}`
    if (account.guest) return `guest:${account.guest.id}`
    return null
  }
  async start(id: string | null): Promise<void> {
    this.wanted = id
    if (id === this.account) return
    this.stop()
    if (!id) return
    const cache = await cacheOf(id, !!account.user)
    const where = await places()
    if (this.wanted !== id || this.account !== null) return
    this.account = id
    this.where = where
    startedFor(id)
    if (account.user) this.held.add(id)
    const engine = new ChatEngine(
      cache,
      remoteFor(id, (listed) => {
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
    this.cache = cache
    this.engine = engine
    this.takeBlocks(keptBlocks(id), false)
    unawaited(this.loadBlocks())
    for (const one of await cache.drafts().catch(() => [])) {
      if (where?.retired(one.chat)) void cache.write([{ t: 'undraft', chat: one.chat }]).catch(() => undefined)
      else if (!this.unsaved.has(one.chat)) this.drafts.set(one.chat, one.text)
    }
    void this.saveDrafts()
    this.stops.push(
      engine.listen((change) => {
        if (change.t === 'messages') {
          this.countLater(change.chat)
          const arrived = change.arrived.filter((one) => !this.hidden.has(one.author))
          if (arrived.length) for (const hear of this.arrivals) hear(change.chat, arrived)
        }
        if (change.t === 'outbox') {
          const over = change.over?.map(postedIn) ?? []
          heldFiles.letGo((one) => one.message !== null && over.includes(one.message))
        }
        if (change.t === 'list') this.drawList()
      }),
    )
    this.drawList()
    engine.flushAll().catch(() => undefined)
    await engine.refresh().catch(() => false)
    if (this.engine !== engine) return
    this.ready = true
    await this.lookForPointers()
  }
  private readonly held = new Set<string>()
  async forget(accountGone = false): Promise<void> {
    const cache = this.cache
    const who = this.wanted
    if (accountGone && who) {
      this.held.delete(who)
      heldFiles.letGo((one) => one.who === who)
    }
    const saved = this.saveDrafts()
    this.wanted = null
    this.stop()
    this.forgetFiles(true)
    await saved
    if (cache) await leave(cache, accountGone).catch(() => undefined)
  }
  private stop(): void {
    void this.saveDrafts()
    this.unsaved.clear()
    this.waitingOffers.clear()
    for (const stop of this.stops.splice(0)) stop()
    for (const held of [...this.views.values()]) {
      held.holds = 1
      held.view.close()
    }
    this.views.clear()
    this.looking?.()
    this.looking = null
    this.lookWait = LOOK_FIRST
    this.missing = false
    this.engine?.stop()
    this.engine = null
    this.cache = null
    this.account = null
    this.places = new Map()
    this.blocked = []
    this.hidden = new Set()
    forgetMoves()
    this.gone.clear()
    this.unread.clear()
    this.countedAt.clear()
    this.drafts.clear()
    this.people.clear()
    this.forgetFiles(false)
    this.list = []
    this.ready = false
  }
  async reconnected(): Promise<void> {
    const engine = this.engine
    if (!engine) return
    unawaited(this.loadBlocks())
    await engine.flushAll()
    for (let wait = HEARD_FIRST; this.engine === engine && wait <= HEARD_LAST; wait *= 2) {
      if (await engine.refresh()) return
      await new Promise((settle) => setTimeout(settle, wait))
    }
  }
  lookAgain(): Promise<void> {
    return this.engine ? this.lookForPointers() : Promise.resolve()
  }
  poked(said: unknown): void {
    const poke = chatPokeOf(said)
    if (poke) this.engine?.poked(poke)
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
    const kept = await this.cache?.messages(chat, [id]).catch(() => [])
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
    this.unread.clear()
    this.countedAt.clear()
    this.drawList()
    if (recopy) void this.engine?.recopy().catch(() => undefined)
  }
  private async loadBlocks(): Promise<void> {
    const id = this.account
    const said = await http.listBlocks().catch(() => null)
    if (said && this.account === id) this.takeBlocks(said)
  }
  async block(who: Who): Promise<boolean> {
    if (who === this.me || this.hidden.has(who)) return this.hidden.has(who)
    if (!(await http.putBlock(who).catch(() => false))) return false
    this.takeBlocks([...this.blocked, who])
    return true
  }
  async unblock(who: Who): Promise<boolean> {
    if (!this.hidden.has(who)) return true
    if (!(await http.dropBlock(who).catch(() => false))) return false
    this.takeBlocks(this.blocked.filter((one) => one !== who))
    return true
  }
  report(chat: string, about: { message?: string; who?: Who }, reason: string): Promise<boolean> {
    return http.sendReport(chat, { ...about, reason }).catch(() => false)
  }
  async markRead(chat: string, seq: number): Promise<void> {
    const engine = this.engine
    if (engine?.readTo(chat, seq)) await engine.tellRead(chat, seq, false).catch(() => false)
  }
  private drawList(): void {
    const engine = this.engine
    if (!engine) return
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read in this call
    const spaces = new Map<string, string>()
    const entries: ChatEntry[] = []
    for (const chat of engine.chats.values()) {
      const row = chat.row
      if (!row || this.gone.has(chat.id)) continue
      const place = this.places.get(chat.id) ?? null
      let root = place?.root ?? spaces.get(row.space) ?? null
      if (!root) {
        root = this.where?.rootOf(row.space) ?? null
        if (root) spaces.set(row.space, root)
      }
      const behind = row.lastSeq > row.readSeq && row.lastBy !== this.me && !this.hides(row.lastBy)
      if (this.countedAt.get(chat.id) !== row.readSeq) this.countLater(chat.id)
      const counted = row.readSeq >= row.lastSeq ? 0 : (this.unread.get(chat.id) ?? 0)
      entries.push({
        id: chat.id,
        space: row.space,
        root,
        path: place?.path ?? null,
        file: row.file ?? null,
        name: place ? chatName(place.path) : this.where ? null : (row.name ?? null),
        role: row.role,
        members: row.members,
        lastSeq: row.lastSeq,
        lastAt: row.lastAt,
        lastBy: row.lastBy,
        readSeq: row.readSeq,
        unread: Math.max(counted, behind && chat.seq < row.lastSeq ? 1 : 0),
        mentions: row.mentions,
        notify: row.notify,
        mutedUntil: row.mutedUntil,
        meta: row.meta,
        category: row.category ?? null,
        place: row.place ?? null,
      })
    }
    entries.sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0))
    const before = new Map(this.list.map((one) => [one.id, one.members]))
    this.list = this.where ? entries.filter((one) => one.path !== null) : entries
    for (const one of entries) {
      const was = before.get(one.id)
      if (was === undefined || was === one.members) continue
      this.people.delete(one.id)
      this.views.get(one.id)?.view.relist()
    }
    for (const listener of this.listeners) listener()
    this.missing = this.where !== null && entries.some((one) => !one.path)
    if (this.missing) this.awaitPointers()
    else this.lookWait = LOOK_FIRST
  }
  private awaitPointers(): void {
    if (this.looking) return
    this.where?.nudge()
    this.looking = inFront(() => {
      this.looking = null
      this.lookWait = Math.min(this.lookWait * 2, LOOK_AGAIN)
      void this.lookForPointers()
        .catch(() => undefined)
        .finally(() => {
          if (this.engine && this.missing) this.awaitPointers()
        })
    }, this.lookWait)
  }
  private rank(chat: string, place: Place): number {
    const space = this.engine?.chats.get(chat)?.row?.space ?? null
    const home = space !== null && this.remoteOf(place.root) === space ? 2 : 0
    const own = ownPointer(chat)
    return home + (own !== null && samePath(own, place.path) ? 1 : 0)
  }
  private remoteOf(root: string): string | null {
    return this.where?.remoteOf(root) ?? null
  }
  private counting = new Set<string>()
  private countLater(chat: string): void {
    if (this.counting.has(chat)) return
    this.counting.add(chat)
    queueMicrotask(() => void this.count(chat))
  }
  private async count(chat: string): Promise<void> {
    this.counting.delete(chat)
    const me = this.me
    const row = this.engine?.chats.get(chat)?.row
    if (!me || !row || !this.cache) return
    const all = await this.cache.unread(chat, row.readSeq, me).catch(() => 0)
    const count = all && this.hidden.size ? Math.max(0, all - (await this.hiddenAfter(chat, row.readSeq, me))) : all
    this.countedAt.set(chat, row.readSeq)
    if (this.unread.get(chat) === count) return
    this.unread.set(chat, count)
    this.drawList()
  }
  private async hiddenAfter(chat: string, after: number, me: Who): Promise<number> {
    const rows = (await this.cache?.window({ chat, after, limit: HIDDEN_COUNTED }).catch(() => [])) ?? []
    return rows.filter(
      ({ message }) => isMain(message) && !message.deleted && message.author !== me && this.hidden.has(message.author),
    ).length
  }
  private async lookForPointers(): Promise<void> {
    if (!this.where) return
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read in this call
    const ranked = new Map<string, Map<string, number>>()
    const unread: string[] = []
    const found = await findPointers(
      (chat, place) => {
        const rank = this.rank(chat, place)
        // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read in this call
        const ranks = ranked.get(chat) ?? new Map<string, number>()
        ranked.set(chat, ranks.set(place.path, rank))
        return rank
      },
      (root) => unread.push(root),
    ).catch(() => null)
    const engine = this.engine
    if (!found || !engine) return
    for (const [chat, place] of found) {
      const own = ownPointer(chat)
      if (own !== null && unread.some((root) => within(root, own) !== null)) continue
      const ranks = [...(ranked.get(chat)?.values() ?? [])]
      const top = ranks.reduce((high, one) => Math.max(high, one), -Infinity)
      keepOwnPointer(chat, ranks.filter((one) => one === top).length > 1 ? null : place.path)
    }
    for (const [chat, path] of ownPointers()) {
      if (found.has(chat) || unread.some((root) => within(root, path) !== null)) continue
      keepOwnPointer(chat, null)
    }
    const went = [...this.places.keys()].filter((chat) => !found.has(chat))
    for (const chat of went) this.gone.add(chat)
    for (const chat of found.keys()) this.gone.delete(chat)
    this.places = found
    if (went.length) void engine.refresh().catch(() => false)
    if ([...found.keys()].some((chat) => !engine.chats.get(chat)?.row)) await engine.refresh()
    this.drawList()
  }
  folderMoved(from: string, to: string): void {
    for (const [chat, path] of ownPointers()) {
      const inside = within(from, path)
      if (inside !== null) keepOwnPointer(chat, inside ? joinPath(to, inside) : to)
    }
  }
  pointersSeen(root: string | null, paths: readonly string[]): void {
    if (!this.engine) return
    const placed = [...this.places.values()]
    const known = new Set(placed.map((one) => one.path))
    const held = new Set(paths)
    const came = paths.some((path) => !known.has(path))
    const went = root !== null && placed.some((one) => samePath(one.root, root) && !held.has(one.path))
    if (came || went) void this.lookForPointers()
  }
  open(chat: string): ChatView {
    const held = this.views.get(chat)
    if (held) {
      held.holds += 1
      return held.view
    }
    const view = new View(chat, this.host())
    this.views.set(chat, { view, holds: 1 })
    void view.open().catch(() => undefined)
    for (const one of this.list) if (one.id === chat) this.countLater(chat)
    return view
  }
  private host(): Host {
    const engine = this.engine
    const cache = this.cache
    if (!engine || !cache) throw new Error('chats have not started')
    return {
      engine,
      cache,
      me: () => this.me ?? 'user:nobody',
      entry: (chat) => this.entry(chat),
      token: () => account.token,
      device: async () => {
        const { hub, deviceId } = await import('../../hub/src/api')
        return hub.device ?? (await deviceId().catch(() => null))
      },
      members: (chat) => this.members(chat),
      profile: (who) => {
        if (!who.startsWith('user:')) return
        void import('../../accounts/src/api').then(({ people }) => people.refresh(who.slice(5)))
        this.people.clear()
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
  async send(chat: string, event: Event): Promise<void> {
    const engine = this.engine
    if (!engine) throw new Error('chats have not started')
    await engine.queue(chat, event)
  }
  private async postOf(chat: string, draft: Draft): Promise<Post> {
    const members = await this.members(chat).catch(() => [])
    const mentions = mentionsIn(
      draft.body,
      members.map((one) => ({ who: one.who, name: one.name ?? '' })),
    )
    const post: Post = { kind: 'post', id: newId(), message: draft.message ?? newId(), body: draft.body }
    if (draft.parent) post.parent = draft.parent
    if (draft.quote) post.quote = draft.quote
    if (draft.files?.length) post.files = draft.files.slice(0, MOST_FILES)
    if (draft.poll) post.poll = draft.poll
    if (draft.preview) post.preview = draft.preview
    if (draft.via) post.via = draft.via
    if (draft.parent && draft.alsoToChat) post.alsoToChat = true
    if (mentions.length) post.mentions = mentions
    return post
  }
  private async keepFor(as: string, key: string, words: string): Promise<void> {
    if (!this.held.has(as)) return
    const theirs = await cacheOf(as, true)
    const before = (await theirs.drafts()).find((one) => one.chat === key)?.text ?? ''
    const text = joined(before, words)
    if (text !== before) await theirs.write([{ t: 'draft', draft: { chat: key, text, at: Date.now() } }])
  }
  private async refused(chat: string, { account: as, kept, body, parent }: Draft): Promise<never> {
    if (as !== null && !kept && body) await this.keepFor(as, draftKeyOf(chat, parent), body)
    throw new OtherAccount()
  }
  async post(chat: string, draft: Draft): Promise<string> {
    const post = await this.postOf(chat, draft)
    if (draft.account === null || draft.account !== this.account) return this.refused(chat, draft)
    await this.send(chat, post)
    return post.message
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
  async schedule(chat: string, draft: Draft, sendAt: number): Promise<string> {
    const post = await this.postOf(chat, draft)
    if (draft.account === null || draft.account !== this.account) return this.refused(chat, draft)
    await this.send(chat, { kind: 'schedule', id: newId(), sendAt, post })
    return post.message
  }
  async scheduled(chat: string): Promise<Scheduled[]> {
    return (await http.scheduledOf(chat)) ?? []
  }
  edit(chat: string, message: string, body: string, files?: FileRef[]): Promise<void> {
    return this.send(chat, {
      kind: 'edit',
      id: newId(),
      target: message,
      body,
      ...(files ? { files } : {}),
    })
  }
  async remove(chat: string, message: string): Promise<void> {
    const engine = this.engine
    if (!engine) throw new Error('chats have not started')
    await engine.takeBack(chat, { kind: 'delete', id: newId(), target: message })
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
    const engine = this.engine
    const me = this.me
    const cache = this.cache
    const as = this.account
    if (!engine || !me || !cache) return null
    const now = Date.now()
    const waiting = engine
      .pending(chat)
      .filter((row) => row.event.kind === 'post' && now - row.madeAt <= UNSEND_WITHIN)
      .at(-1)
    if (waiting?.event.kind === 'post') {
      const { body, message } = waiting.event
      if (as) heldFiles.takeBack(as, (one) => one === message)
      await this.remove(chat, message)
      return body
    }
    const last = (await cache.window({ chat, limit: 20 }))
      .map((one) => one.message)
      .filter((one) => one.author === me && !one.deleted && now - one.at <= UNSEND_WITHIN)
      .at(-1)
    if (!last || as !== this.account) return null
    await this.remove(chat, last.id)
    return last.body
  }
  async retry(chat: string, message: string): Promise<void> {
    const engine = this.engine
    await engine?.retry(engine.rowsAbout(chat, message).map((row) => row.id))
  }
  async discard(chat: string, message: string): Promise<void> {
    await this.engine?.discard(chat, message)
  }
  async notifyFor(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<void> {
    if (!(await http.putMe(chat, notify, mutedUntil).catch(() => false))) return
    const held = this.engine?.chats.get(chat)
    if (held?.row) {
      held.row = { ...held.row, notify, mutedUntil }
      this.drawList()
    }
  }
  members(chat: string): Promise<ChatMember[]> {
    let asked = this.people.get(chat)
    if (!asked) {
      asked = http.membersOf(chat).then(
        (members) => {
          if (!members) this.people.delete(chat)
          return members ?? []
        },
        () => {
          this.people.delete(chat)
          return []
        },
      )
      this.people.set(chat, asked)
    }
    return asked
  }
  parse(query: string): SearchQuery {
    return parseSearch(query, dayOf(Date.now()))
  }
  async search(query: string, chat?: string): Promise<Hit[]> {
    const cache = this.cache
    const me = this.me
    if (!cache || !me) return []
    if (!isNative) {
      const found = (await http.searchOnAccount(query, chat)) ?? []
      return found.flatMap((one) => {
        const message = this.seen(one.message)
        return message ? [{ chat: one.chat, message }] : []
      })
    }
    const asked = this.parse(query)
    const names = new Map(this.list.map((one) => [one.id, one.name ?? '']))
    const inChats = asked.in.length
      ? this.list
          .filter((one) => asked.in.some((name) => name.toLowerCase() === (one.name ?? '').toLowerCase()))
          .map((one) => one.id)
      : []
    if (asked.in.length && !inChats.length) return []
    const chats = chat ? [chat] : inChats
    const candidates = await cache.search({
      chats,
      words: asked.words,
      phrases: asked.phrases,
      has: asked.has,
      reply: asked.isReply,
      ...(asked.since ? { since: startOf(asked.since) } : {}),
      ...(asked.until ? { until: startOf(asked.until) } : {}),
      limit: 2000,
    })
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- built and read in this call
    const known = new Map<Who, string[]>()
    for (const id of new Set(candidates.map((one) => one.chat))) {
      for (const member of await this.members(id).catch(() => [])) {
        if (member.name) known.set(member.who, [member.name])
      }
    }
    if (account.name) known.set(me, [account.name])
    return candidates
      .filter(({ chat: id, kept }) =>
        matches(asked, {
          message: kept.message,
          chat: names.get(id) ?? '',
          me,
          namesOf: (who) => known.get(who) ?? [],
          dayOf,
        }),
      )
      .flatMap(({ chat: id, kept }) => {
        const message = this.seen(kept.message)
        return message ? [{ chat: id, message }] : []
      })
      .slice(0, 100)
  }
  async linking(names: readonly string[]): Promise<Hit[]> {
    const cache = this.cache
    if (!cache) return []
    const wanted = new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean))
    const hits: Hit[] = []
    for (const name of wanted) {
      const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
      if (!words.length) continue
      for (const { chat, kept } of await cache.search({ words, limit: 500 })) {
        const linked = [...kept.message.body.matchAll(WIKILINK)].some((found) =>
          wanted.has((found[1] ?? '').trim().toLowerCase()),
        )
        if (
          linked &&
          !this.hidden.has(kept.message.author) &&
          !hits.some((one) => one.message.id === kept.message.id)
        ) {
          hits.push({ chat, message: kept.message })
        }
      }
    }
    return hits.sort((a, b) => b.message.at - a.message.at)
  }
  async history(chat: string, ask: HistoryAsk): Promise<Message[]> {
    const engine = this.engine
    const cache = this.cache
    if (!engine || !cache) return []
    await engine.sync(chat).catch(() => undefined)
    const limit = Math.max(1, ask.limit)
    let around: number | undefined
    let parent = ask.parent
    if (ask.around !== undefined) {
      const found = (await cache.messages(chat, [ask.around]))[0]?.message
      if (!found) return []
      around = found.seq
      if (found.parent && !found.alsoToChat) parent ??= found.parent
    }
    const kept = await cache.window({
      chat,
      limit,
      ...(parent !== undefined ? { parent } : {}),
      ...(around !== undefined ? { around } : {}),
      ...(ask.after !== undefined ? { after: ask.after } : {}),
      ...(ask.before !== undefined ? { before: ask.before } : {}),
    })
    return kept.flatMap((one) => this.seen(one.message) ?? [])
  }
  draft(chat: string): string {
    return this.drafts.get(chat) ?? ''
  }
  private readonly offered = new Set<(offer: Offer) => void>()
  private readonly waitingOffers = new Map<string, Offer>()
  offer(chat: string, text: string, more: { parent?: string; note?: string } = {}): void {
    const key = draftKeyOf(chat, more.parent)
    this.keepDraft(key, joined(this.draft(key), text))
    const offer: Offer = { chat, ...more }
    this.waitingOffers.set(key, offer)
    for (const hear of this.offered) hear(offer)
  }
  offers(listener: (offer: Offer) => void): () => void {
    this.offered.add(listener)
    return () => this.offered.delete(listener)
  }
  takeOffer(chat: string, parent?: string): Offer | null {
    const key = draftKeyOf(chat, parent)
    const offer = this.waitingOffers.get(key) ?? null
    this.waitingOffers.delete(key)
    return offer
  }
  private async remoteNote(path: string): Promise<{ space: string; note: string } | null> {
    const where = this.where ?? (await places())
    const root = where?.rootHolding(path)
    const space = root ? (where?.remoteOf(root) ?? null) : null
    const note = where?.noteId(path)
    return space && note ? { space, note } : null
  }
  async noteReach(chat: string, path: string) {
    const at = await this.remoteNote(path)
    const reach = at ? await http.noteReachOf(chat, at.space, at.note) : null
    return reach && neverShared(path) ? { ...reach, share: false } : reach
  }
  async shareNote(chat: string, path: string): Promise<boolean> {
    if (neverShared(path)) return false
    const at = await this.remoteNote(path)
    return at ? await http.shareNote(chat, at.space, at.note) : false
  }
  keepDraft(chat: string, text: string): void {
    if (this.draft(chat) === text) return
    if (text) this.drafts.set(chat, text)
    else this.drafts.delete(chat)
    this.unsaved.add(chat)
    this.saveSoon()
  }
  private readonly unsaved = new Set<string>()
  private readonly saveSoon = afterQuiet(() => void this.saveDrafts(), 600, 3000)
  private async saveDrafts(): Promise<void> {
    if (!this.cache || !this.unsaved.size) return
    const chats = [...this.unsaved]
    this.unsaved.clear()
    const at = Date.now()
    await this.cache
      .write(
        chats.map((chat) => {
          const text = this.draft(chat)
          return text ? { t: 'draft', draft: { chat, text, at } } : { t: 'undraft', chat }
        }),
      )
      .catch(() => undefined)
  }
  async upload(bytes: Uint8Array): Promise<string | null> {
    const digest = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
    const hash = [...new Uint8Array(digest)].map((one) => one.toString(16).padStart(2, '0')).join('')
    return (await http.putBlob(hash, bytes)) ? hash : null
  }
  private readonly urls = new Map<string, Promise<string | null>>()
  private readonly blobs = new Map<string, Promise<Blob | null>>()
  fileEpoch = $state(0)
  fileBlob(chat: string, hash: string): Promise<Blob | null> {
    const held = heldFiles.blobOf(hash)
    if (held) return Promise.resolve(held)
    const key = `${this.me}/${chat}/${hash}`
    let blob = this.blobs.get(key)
    if (!blob) {
      blob = http.fileOf(chat, hash).then((one) => {
        if (!one && this.blobs.get(key) === blob) this.blobs.delete(key)
        return one
      })
      this.blobs.set(key, blob)
    }
    return blob
  }
  fileUrl(chat: string, hash: string): Promise<string | null> {
    const key = `${this.me}/${chat}/${hash}`
    let url = this.urls.get(key)
    if (!url) {
      url = this.fileBlob(chat, hash).then((blob) => {
        if (blob) return URL.createObjectURL(blob)
        if (this.urls.get(key) === url) this.urls.delete(key)
        return null
      })
      this.urls.set(key, url)
    }
    return url
  }
  private forgetFiles(all: boolean): void {
    const mine = `${this.me}/`
    this.fileEpoch++
    for (const key of this.blobs.keys()) if (all || !key.startsWith(mine)) this.blobs.delete(key)
    for (const [key, url] of this.urls) {
      if (!all && key.startsWith(mine)) continue
      this.urls.delete(key)
      void url.then((one) => one && URL.revokeObjectURL(one))
    }
  }
  async preview(url: string): Promise<Preview | null> {
    const { previewOf } = await import('./preview')
    return previewOf(url, (bytes) => this.upload(bytes))
  }
  async make(folder: string, name: string): Promise<string | null> {
    const place = await makePointer(folder, name)
    if (!place) return null
    const chat = await readPointer(place.path)
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- `list` is what renders
    if (chat) this.places = new Map(this.places).set(chat, place)
    if (chat) keepOwnPointer(chat, place.path)
    await this.engine?.refresh()
    return place.path
  }
  async makeCategory(space: string, name: string): Promise<string | null> {
    const made = await http.makeCategory(space, name).catch(() => null)
    if (made) this.categories = [...this.categories.filter((one) => one.id !== made.id), made]
    return made?.id ?? null
  }
  async changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean> {
    const before = this.categories
    this.categories = before.map((one) => (one.id === id ? { ...one, ...change } : one))
    const done = await http.changeCategory(id, change).catch(() => false)
    if (!done) this.categories = before
    return done
  }
  async dropCategory(id: string): Promise<boolean> {
    const before = { categories: this.categories, list: this.list }
    this.categories = before.categories.filter((one) => one.id !== id)
    this.list = before.list.map((one) => (one.category === id ? { ...one, category: null, place: null } : one))
    const done = await http.dropCategory(id).catch(() => false)
    if (!done) Object.assign(this, before)
    void this.engine?.refresh().catch(() => false)
    return done
  }
  async fileChat(chat: string, category: string | null, place: number | null): Promise<boolean> {
    const before = this.list
    this.list = before.map((one) => (one.id === chat ? { ...one, category, place } : one))
    const done = await http.fileChat(chat, category, place).catch(() => false)
    if (!done) this.list = before
    void this.engine?.refresh().catch(() => false)
    return done
  }
  relisted(): void {
    void this.engine?.refresh().catch(() => false)
  }
  placedAt(chat: string): string | null {
    return this.places.get(chat)?.path ?? null
  }
  chatAt(path: string): Promise<string | null> {
    return readPointer(path)
  }
  async pointerMoved(from: string | null, to: string | null): Promise<void> {
    const before = [...this.places].find(([, place]) => from !== null && place.path === from)
    const chat = to ? await readPointer(to) : null
    // eslint-disable-next-line svelte/prefer-svelte-reactivity -- `list` is what renders
    const next = new Map(this.places)
    if (before) next.delete(before[0])
    if (before && !chat) this.gone.add(before[0])
    if (chat) this.gone.delete(chat)
    const row = chat ? (this.engine?.chats.get(chat)?.row ?? null) : null
    const root = to ? (this.where?.rootHolding(to) ?? null) : null
    const moved = before !== undefined && row !== null && root !== null && this.remoteOf(root) !== row.space
    if ((before && !chat) || (chat !== null && !row) || moved) {
      void this.engine?.refresh().catch(() => false)
    }
    const own = chat ? ownPointer(chat) : null
    if (chat && to && own !== null && from !== null && samePath(own, from)) {
      keepOwnPointer(chat, to)
    }
    if (chat && to && root) {
      const place = { root, path: to }
      const held = next.get(chat)
      if (!held || this.rank(chat, place) > this.rank(chat, held)) next.set(chat, place)
    }
    this.places = next
    this.drawList()
  }
}
export const chats = new ChatsStore()
