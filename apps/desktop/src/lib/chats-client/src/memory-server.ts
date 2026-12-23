import { type Event, matches, type Notify, parseSearch, type Post, ulid, type Who } from '@orden/chats'
import { hiddenEvent } from '@orden/chats/hidden'
import type { ChatCategory, ChatList, ChatRow, Results } from '@orden/chats/wire'
import type { ChatPlaces, ChatPlacesHeard } from '@orden/contracts'
import { waited, within } from '../../platform/src/api'
import { MemoryCache } from './cache'
import { MemoryChat } from './memory-chat'
import { type ChatServer, idOf } from './server'
import type { ChatMember, Hit } from './shapes'
import type { Heard, Live } from './socket'
import { type ChatsStore, storeOn } from './store.svelte'
import { dayOf } from './view/when'

interface Room {
  readonly path: string
  readonly root: string
  readonly chat: MemoryChat
  readonly members: readonly ChatMember[]
  readonly hearing: Set<Heard>
  row: ChatRow
}
const hex = () => crypto.randomUUID().replaceAll('-', '')
export class MemoryServer implements ChatServer {
  delay = 0
  readonly rooms = new Map<string, Room>()
  private readonly files = new Map<string, Blob | string>()
  private categories: readonly ChatCategory[] = []
  private blocked: readonly Who[] = []
  private shown: ChatsStore | null = null
  private pointers: ChatPlacesHeard | null = null
  constructor(
    readonly me: Who,
    readonly now: () => number = Date.now,
  ) {}
  async store(): Promise<ChatsStore> {
    const cache = new MemoryCache()
    this.shown = storeOn({
      server: this,
      me: () => this.me,
      places: () => Promise.resolve(this.places),
      cache: () => Promise.resolve(cache),
    })
    await this.shown.start(idOf(this.me))
    return this.shown
  }
  readonly id = () => ulid(this.now(), Math.random)
  add(path: string, members: readonly ChatMember[], { root = '', ...row }: Partial<ChatRow> & { root?: string } = {}) {
    const id = `c_${hex()}`
    const folder = root || path.slice(0, path.lastIndexOf('/'))
    const chat = new MemoryChat(this.now)
    this.rooms.set(id, {
      path,
      root: folder,
      chat,
      members,
      hearing: new Set(),
      row: {
        id,
        space: folder,
        role: members.find((one) => one.who === this.me)?.role ?? 'write',
        members: members.length,
        lastSeq: 0,
        lastAt: null,
        lastBy: null,
        readSeq: 0,
        mentions: 0,
        notify: null,
        mutedUntil: null,
        meta: chat.meta,
        ...row,
      },
    })
    this.pointers?.moved(null, path)
    return id
  }
  room(chat: string): Room {
    const room = this.rooms.get(chat)
    if (!room) throw new Error(`no chat ${chat}`)
    return room
  }
  private readonly hides = (who: Who) => this.blocked.includes(who)
  place(chat: string, who: Who, event: Event) {
    const room = this.room(chat)
    const head = room.chat.head
    const result = room.chat.place(who, event, room.members.find((one) => one.who === who)?.role)
    const logged = room.chat.log[head]
    if (!logged) return result
    const { row } = room
    room.row = { ...row, lastSeq: logged.seq, meta: room.chat.meta }
    const hidden = hiddenEvent(logged, this.hides)
    for (const hear of room.hearing) {
      if (hidden) hear.behind(logged.seq)
      else hear.events([logged])
    }
    if (logged.kind !== 'post') return result
    const { seq, at } = logged
    const mention = who !== this.me && logged.mentions?.includes(this.me) === true
    const heard = who === this.me ? { readSeq: seq } : { mentions: row.mentions + Number(mention) }
    room.row = { ...room.row, lastAt: at, lastBy: who, ...heard }
    this.shown?.poked({ t: 'chat', chat, seq, at, by: who, mention })
    return result
  }
  speak(chat: string, who: Who, body: string, more: Partial<Post> = {}): string {
    const message = this.id()
    this.place(chat, who, { kind: 'post', id: this.id(), message, body, ...more })
    return message
  }
  typing(chat: string, who: Who): void {
    for (const hear of this.room(chat).hearing) hear.typing(who, undefined)
  }
  readonly at = (path: string) => [...this.rooms.values()].find((one) => one.path === path)?.row.id ?? null
  filed(file: Blob | string): string {
    const hash = hex() + hex()
    this.files.set(hash, file)
    return hash
  }
  private readonly rootHolding = (path: string) =>
    [...this.rooms.values()].find((one) => within(one.root, path) !== null)?.root ?? null
  readonly places: ChatPlaces = {
    rootHolding: this.rootHolding,
    rootOf: (space) => space,
    remoteOf: (root) => root,
    noteId: (path) => path,
    nudge: () => undefined,
    retired: () => false,
    find: () => Promise.resolve(new Map([...this.rooms].map(([id, { root, path }]) => [id, { root, path }]))),
    read: (path) => Promise.resolve(this.at(path)),
    make: (folder, name) => {
      const place = { root: this.rootHolding(folder) ?? folder, path: `${folder}/${name}.chat` }
      this.add(place.path, [{ who: this.me, name: 'Me', role: 'owner' }], { root: place.root })
      return Promise.resolve(place)
    },
    under: () => Promise.resolve([]),
    left: () => Promise.resolve(null),
    follow: (heard) => {
      this.pointers = heard
    },
  }
  listChats(): Promise<ChatList> {
    return Promise.resolve({ chats: [...this.rooms.values()].map((one) => one.row), categories: [...this.categories] })
  }
  eventsOf(chat: string, after: number) {
    return Promise.resolve(this.room(chat).chat.eventsAfter(after, this.blocked.length ? this.hides : undefined))
  }
  stateOf(chat: string, before?: number) {
    return Promise.resolve(this.room(chat).chat.stateBefore(before, this.blocked.length ? this.hides : undefined))
  }
  async sendEvents(chat: string, events: readonly Event[]): Promise<Results> {
    if (this.delay) await waited(this.delay)
    return { results: events.map((event) => this.place(chat, this.me, event)) }
  }
  private setRow(chat: string, change: Partial<ChatRow>): Promise<boolean> {
    const room = this.room(chat)
    room.row = { ...room.row, ...change }
    return Promise.resolve(true)
  }
  postRead(chat: string, seq: number): Promise<boolean> {
    return this.setRow(chat, { readSeq: seq, mentions: 0 })
  }
  putMe(chat: string, notify: Notify | null, mutedUntil: number | null): Promise<boolean> {
    return this.setRow(chat, { notify, mutedUntil })
  }
  fileChat(chat: string, category: string | null, place: number | null): Promise<boolean> {
    return this.setRow(chat, { category, place })
  }
  makeCategory(space: string, name: string): Promise<ChatCategory> {
    const place = Math.max(0, ...this.categories.map((one) => one.place)) + 1
    const made = { id: `k_${hex()}`, space, name, place }
    this.categories = [...this.categories, made]
    return Promise.resolve(made)
  }
  changeCategory(id: string, change: { name?: string; place?: number }): Promise<boolean> {
    this.categories = this.categories.map((one) => (one.id === id ? { ...one, ...change } : one))
    return Promise.resolve(true)
  }
  dropCategory(id: string): Promise<boolean> {
    this.categories = this.categories.filter((one) => one.id !== id)
    return Promise.resolve(true)
  }
  membersOf(chat: string): Promise<ChatMember[]> {
    return Promise.resolve([...this.room(chat).members])
  }
  scheduledOf(chat: string) {
    return Promise.resolve([...this.room(chat).chat.scheduled.values()])
  }
  searchOnAccount(query: string, chat?: string): Promise<Hit[]> {
    const asked = parseSearch(query, dayOf(this.now()))
    const hits = [...this.rooms].flatMap(([id, { path, members, chat: held }]) => {
      if (chat !== undefined && chat !== id) return []
      const name = path.slice(path.lastIndexOf('/') + 1, -'.chat'.length)
      const namesOf = (who: Who) => members.flatMap((one) => (one.who === who && one.name ? [one.name] : []))
      return [...held.messages().values()]
        .filter((message) => matches(asked, { message, chat: name, me: this.me, namesOf, dayOf }))
        .map((message) => ({ chat: id, message }))
    })
    return Promise.resolve(hits.sort((a, b) => b.message.at - a.message.at))
  }
  readonly noteReachOf = () => Promise.resolve(null)
  readonly shareNote = () => Promise.resolve(true)
  readonly sendReport = () => Promise.resolve(true)
  listBlocks(): Promise<Who[]> {
    return Promise.resolve([...this.blocked])
  }
  putBlock(who: Who): Promise<boolean> {
    this.blocked = [...this.blocked, who]
    return Promise.resolve(true)
  }
  dropBlock(who: Who): Promise<boolean> {
    this.blocked = this.blocked.filter((one) => one !== who)
    return Promise.resolve(true)
  }
  putBlob(hash: string, bytes: Uint8Array): Promise<boolean> {
    this.files.set(hash, new Blob([new Uint8Array(bytes)]))
    return Promise.resolve(true)
  }
  async fileOf(_chat: string, hash: string): Promise<Blob | null> {
    const file = this.files.get(hash) ?? null
    return typeof file === 'string' ? (await fetch(file)).blob() : file
  }
  live(chat: string, _since: () => number, heard: Heard): Promise<Live> {
    const { hearing } = this.room(chat)
    hearing.add(heard)
    heard.state(true)
    heard.here([this.me])
    return Promise.resolve({
      typing: () => true,
      read: (seq) => {
        void this.postRead(chat, seq)
        return true
      },
      close: () => hearing.delete(heard),
    })
  }
}
