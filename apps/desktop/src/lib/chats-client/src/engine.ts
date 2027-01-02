import { unawaited } from '@orden/contracts'
import { type Event, type Kept, type Logged, type Message, metaWith, type Who } from '@orden/chats'
import { ulid } from '@orden/chats/ids'
import { MOST_BEHIND, MOST_PAGE } from '@orden/chats/limits'
import {
  type ChatList,
  type ChatPoke,
  type ChatRow,
  eventOf,
  type EventsPage,
  type Refusal,
  type Result,
  type Results,
  type StatePage,
} from '@orden/chats/wire'
import { log, oneAtATime, onePerKey, retrying, type Retrying } from '../../platform/src/api'
import {
  type CacheChange,
  type CachedChat,
  type ChatCache,
  changesRow,
  type OutboxRow,
  type OwedRow,
  type RowChange,
  saysEvent,
} from './cache'
import type { Leaving } from './drafts'
import { foldAll, type Rows } from './fold'
import { asPost, postedIn } from './shapes'

export interface Remote {
  list(): Promise<ChatList | null>
  events(chat: string, after: number): Promise<EventsPage | null>
  state(chat: string, before?: number): Promise<StatePage | null>
  post(chat: string, events: readonly Event[]): Promise<Results | 'gone' | null>
  row(chat: string, change: RowChange['change']): Promise<boolean | null>
}
export type Change =
  | { t: 'messages'; chat: string; kept: Kept[]; gone: string[]; arrived: Message[]; whole?: true }
  | { t: 'outbox'; chat: string; went?: readonly string[] }
  | { t: 'taken'; chat: string; events: Event[] }
  | { t: 'refused'; chat: string; event: Event; why: Refusal }
  | { t: 'list' }
  | { t: 'blocked'; blocked: readonly Who[] }
type Delete = Extract<Event, { kind: 'delete' }>
interface Swap {
  out?: readonly OwedRow[]
  into?: readonly OwedRow[]
  also?: readonly CacheChange[]
  back?: boolean
  wrote?: (() => void) | undefined
}
const BATCH = 50
const PAGES_A_TURN = 20
export class ChatEngine {
  readonly chats = new Map<string, CachedChat>()
  private outbox: OwedRow[] = []
  private readonly placed = new Map<string, number>()
  private readonly line = onePerKey()
  private readonly fills = new Map<string, { since: Logged[]; done: Promise<boolean> }>()
  private readonly sending = new Set<string>()
  private readonly told = new Set<string>()
  private readonly retries = new Map<string, Retrying>()
  private readonly listeners = new Set<(change: Change) => void>()
  private blocks: readonly Who[] = []
  private stopped = false
  constructor(
    private readonly cache: ChatCache,
    private readonly remote: Remote,
    private readonly me: () => Who | null,
    private readonly now: () => number = Date.now,
  ) {}
  async load(stood = this.blocks): Promise<void> {
    await this.line('outbox', async () => {
      const [chats, outbox] = await Promise.all([this.cache.chats(stood), this.cache.outbox()])
      for (const chat of chats) if (!this.chats.has(chat.id)) this.chats.set(chat.id, chat)
      this.outbox = outbox
    })
    for (const chat of new Set(this.outbox.map((row) => row.chat))) this.say({ t: 'outbox', chat })
    this.say({ t: 'list' })
    await this.drop((row) => saysEvent(row) && row.refused !== null && !mayStay(row.event)).catch((error: unknown) =>
      log('warn', `chats: what the server refused stays until the next start: ${String(error)}`),
    )
  }
  listen(listener: (change: Change) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  stop(): void {
    this.stopped = true
    this.listing.rest()
    for (const retry of this.retries.values()) retry.rest()
    this.retries.clear()
  }
  private say(change: Change): void {
    for (const listener of this.listeners) listener(change)
  }
  private chatOf(id: string): CachedChat {
    let chat = this.chats.get(id)
    if (!chat) {
      chat = { id, seq: 0, under: [], older: null, complete: false, row: null }
      this.chats.set(id, chat)
    }
    return chat
  }
  lists(id: string): boolean {
    return !this.stopped && this.chats.has(id) && this.chats.get(id)?.row?.members !== 0
  }
  private readonly listing = retrying(() => void this.refresh().catch(() => false))
  readonly refresh = oneAtATime(() => this.relisted())
  private async relisted(): Promise<boolean> {
    if (this.halted()) return false
    const { blocks } = this
    this.told.clear()
    const listed = await this.remote.list()
    if (this.halted()) return false
    if (!listed) {
      this.listing.again()
      return false
    }
    this.listing.rest()
    if (this.blocks !== blocks) return this.relisted()
    if (listed.blocked) this.standUnder(listed.blocked)
    await this.swap(() => (this.halted() ? {} : this.listed(listed)))
    this.say({ t: 'list' })
    unawaited(this.catchUpAll())
    return true
  }
  private listed(listed: ChatList): Swap {
    const ids = new Set(listed.chats.map((row) => row.id))
    const also: CacheChange[] = []
    const into: OwedRow[] = []
    for (const row of listed.chats) {
      if (!this.lists(row.id)) this.chats.delete(row.id)
      const chat = this.chatOf(row.id)
      const was = chat.row ?? row
      const { lastSeq, lastAt, lastBy, meta } = was.lastSeq > row.lastSeq ? was : row
      const { readSeq, mentions } = this.told.has(row.id) ? was : row
      chat.row = { ...row, lastSeq, lastAt, lastBy, meta, readSeq, mentions }
      also.push({ t: 'chat', chat: { ...chat } })
    }
    const refused = this.rows.filter((row) => row.refused)
    const left = new Set([...this.chats.keys(), ...refused.map((row) => row.chat)].filter((id) => !ids.has(id)))
    for (const id of left) {
      const words = this.events(id).filter((row) => asPost(row.event))
      into.push(...words.filter((one) => !one.refused).map((row) => ({ ...row, refused: 'role' as const })))
      also.push({ t: 'forget', chat: id })
      const was = this.chats.get(id)?.row
      this.chats.delete(id)
      if (!words.length) continue
      const chat = this.chatOf(id)
      Object.assign(chat, { complete: true, row: unlisted(id, was) })
      also.push({ t: 'chat', chat: { ...chat } })
    }
    return { out: this.rows.filter((row) => left.has(row.chat) && !asPost(row.event)), into, also }
  }
  async catchUpAll(): Promise<void> {
    for (const chat of [...this.chats.values()]) {
      if (this.stopped) return
      if (this.lags(chat.id)) await this.sync(chat.id).catch(() => undefined)
    }
  }
  private lags(id: string): boolean {
    const chat = this.lists(id) ? this.chats.get(id) : undefined
    if (!chat) return false
    const behind = (chat.row?.lastSeq ?? 0) > chat.seq || (chat.seq === 0 && !chat.complete)
    return behind || !sameWho(chat.under, this.blocks)
  }
  poked(poke: ChatPoke): void {
    const { seq, readSeq, mentions } = poke
    const chat = this.lists(poke.chat) ? this.chats.get(poke.chat) : undefined
    if (!chat?.row || readSeq === undefined || mentions === undefined) {
      unawaited(this.refresh().catch(() => false))
      return
    }
    const head = seq >= chat.row.lastSeq ? { lastSeq: seq, lastAt: poke.at, lastBy: poke.by } : {}
    chat.row = { ...chat.row, ...head, readSeq, mentions }
    this.told.add(chat.id)
    this.say({ t: 'list' })
    if (seq > chat.seq) unawaited(this.sync(chat.id).catch(() => undefined))
  }
  standUnder(blocks: readonly Who[]): void {
    if (sameWho(blocks, this.blocks)) return
    this.blocks = blocks
    this.say({ t: 'blocked', blocked: blocks })
    unawaited(this.catchUpAll())
  }
  private hidesOf({ hides = this.blocks }: EventsPage | StatePage): readonly Who[] {
    if (!sameWho(hides, this.blocks)) unawaited(this.refresh().catch(() => false))
    return hides
  }
  private readonly unfetched = new Set<string>()
  sync(id: string): Promise<void> {
    const toItsEnd = async (): Promise<boolean> => {
      if (this.halted()) return true
      let chat: CachedChat | null = this.chatOf(id)
      const head = chat.row?.lastSeq ?? 0
      if ((chat.seq === 0 && !chat.complete) || head - chat.seq > MOST_BEHIND) chat = await this.firstCopy(chat)
      if (!chat) return false
      for (let pages = 0; pages < PAGES_A_TURN && !this.stopped; pages++) {
        const page = await this.remote.events(id, chat.seq)
        if (!page) return false
        if (!sameWho(this.hidesOf(page), chat.under)) {
          chat = await this.firstCopy(chat)
          if (!chat) return false
          continue
        }
        const was: number = chat.seq
        await this.folded(chat, page.events, page.upto)
        if (!page.more) return true
        if (chat.seq === was) return false
      }
      unawaited(this.sync(id))
      return true
    }
    return this.line(id, async () => {
      this.unfetched.add(id)
      try {
        if (await toItsEnd()) this.unfetched.delete(id)
      } finally {
        if (this.unfetched.has(id)) this.again(id)
      }
    })
  }
  heard(id: string, events: readonly Logged[]): Promise<void> {
    return this.line(id, async () => {
      const chat = this.chatOf(id)
      const fresh = events.filter((one) => one.seq > chat.seq)
      const whole = fresh.every((one, at) => one.seq === chat.seq + 1 + at)
      if (whole && (chat.seq > 0 || chat.complete)) await this.folded(chat, fresh)
      else unawaited(this.sync(id))
    })
  }
  behind(id: string, seq: number): void {
    const chat = this.chatOf(id)
    if (chat.row) chat.row = { ...chat.row, lastSeq: Math.max(chat.row.lastSeq, seq) }
    void this.sync(id)
  }
  private async firstCopy(was: CachedChat): Promise<CachedChat | null> {
    const page = await this.remote.state(was.id)
    if (!page || this.halted() || this.chats.get(was.id) !== was) return null
    const kept = keptOf(page, page.messages)
    const under = this.hidesOf(page)
    const copied = (): CachedChat => {
      const row = was.row && { ...was.row, meta: page.meta }
      return { ...was, seq: page.seq, under, older: page.next, complete: page.next === null, row }
    }
    await this.cache.write([
      { t: 'forget', chat: was.id },
      { t: 'chat', chat: copied() },
      ...kept.map((one): CacheChange => ({ t: 'message', chat: was.id, kept: one })),
    ])
    if (this.chats.get(was.id) !== was) return null
    const chat = copied()
    this.chats.set(chat.id, chat)
    this.settle(chat.id)
    this.say({ t: 'messages', chat: chat.id, kept, gone: [], arrived: [], whole: true })
    return chat
  }
  holds(id: string): boolean {
    return this.complete(id) && !this.lags(id)
  }
  private complete(id: string): boolean {
    return this.chats.get(id)?.complete === true
  }
  async reach(
    id: string,
    read: () => Promise<Kept[]>,
    enough: (rows: readonly Kept[]) => boolean,
    wanted = () => true,
  ): Promise<{ rows: Kept[]; whole: boolean }> {
    for (;;) {
      const whole = this.complete(id)
      const rows = await read()
      if (whole || enough(rows)) return { rows, whole }
      const more = await this.fill(id).catch(() => false)
      if (!wanted() || (!more && !this.complete(id))) return { rows, whole }
    }
  }
  fill(id: string): Promise<boolean> {
    const going = this.fills.get(id)
    if (going) return going.done
    const since: Logged[] = []
    const done = this.filled(this.chatOf(id), since).finally(() => this.fills.delete(id))
    this.fills.set(id, { since, done })
    return done
  }
  private async filled(chat: CachedChat, since: readonly Logged[]): Promise<boolean> {
    const { id } = chat
    if (this.halted() || chat.complete || (chat.seq === 0 && chat.older === null)) return false
    const page = await this.remote.state(id, chat.older ?? undefined)
    if (!page) return false
    if (!sameWho(this.hidesOf(page), chat.under)) {
      await this.sync(id)
      return this.chats.get(id) !== chat
    }
    return this.line(id, async () => {
      if (this.halted()) return false
      const ids = new Set(page.messages.map((one) => one.id))
      const missed = since.some((event) => event.seq > page.seq && mayChange(event, ids))
      if (this.chats.get(id) !== chat || missed) return true
      const have = new Set((await this.cache.messages(id, [...ids])).map((one) => one.message.id))
      if (this.halted()) return false
      const fresh = page.messages.filter((one) => !have.has(one.id))
      const kept = keptOf(page, fresh)
      const reach = { older: page.next, complete: page.next === null }
      await this.cache.write([
        { t: 'chat', chat: { ...chat, ...reach } },
        ...kept.map((one): CacheChange => ({ t: 'message', chat: id, kept: one })),
      ])
      Object.assign(chat, reach)
      this.say({ t: 'messages', chat: id, kept, gone: [], arrived: [] })
      return true
    })
  }
  private async folded(chat: CachedChat, events: readonly Logged[], upto = 0): Promise<void> {
    const id = chat.id
    const rows: Rows = {
      messages: (ids) => this.cache.messages(id, ids),
      replies: (parent) => this.cache.window({ chat: id, parent, limit: 2 * MOST_PAGE }),
    }
    const folded = await foldAll(events, rows, chat.seq)
    const { kept, gone } = folded
    const seq = Math.max(folded.seq, upto)
    if (seq === chat.seq || this.halted()) return
    const me = this.me()
    const fresh = events.filter((one) => one.seq > chat.seq)
    const reached = () => ({ seq, row: chat.row && rowAfter(chat.row, fresh, seq, me) })
    await this.cache.write([
      { t: 'chat', chat: { ...chat, ...reached() } },
      ...[...kept.values()].map((one): CacheChange => ({ t: 'message', chat: id, kept: one })),
      ...[...gone].map((one): CacheChange => ({ t: 'unmessage', chat: id, id: one })),
    ])
    Object.assign(chat, reached())
    this.fills.get(id)?.since.push(...fresh)
    const arrived = fresh.flatMap((event) => {
      if (event.kind !== 'post' || event.author === me) return []
      const message = kept.get(event.message)?.message
      return message ? [message] : []
    })
    this.settle(id)
    const deleted = (one: string) => gone.has(one) || kept.get(one)?.message.deleted === true
    unawaited(this.drop((row) => row.refused !== null && row.event.kind === 'delete' && deleted(row.event.target)))
    this.say({ t: 'messages', chat: id, kept: [...kept.values()], gone: [...gone], arrived })
    this.say({ t: 'list' })
  }
  private events(chat: string): OutboxRow[] {
    return this.outbox.filter(saysEvent).filter((row) => row.chat === chat)
  }
  private changes(chat: string): OutboxRow<RowChange>[] {
    return this.outbox.filter(changesRow).filter((row) => row.chat === chat)
  }
  rowOf(chat: string): ChatRow | null {
    const row = this.chats.get(chat)?.row ?? null
    return row && this.changes(chat).reduce((now, { event }) => rowWith(now, event.change), row)
  }
  async changeRow(chat: string, changed: () => RowChange['change'] | null): Promise<void> {
    const owes = await this.swap(() => {
      const change = changed()
      if (!change) return {}
      const event: RowChange = { kind: 'row', id: ulid(this.now(), Math.random), change }
      const about = aboutOf(event)
      return {
        out: this.changes(chat).filter((row) => aboutOf(row.event) === about),
        into: [this.owed(chat, event)],
      }
    })
    if (owes) unawaited(this.flush(chat))
  }
  async readTo(chat: string, seq: number, back = false): Promise<boolean> {
    let listed = false
    await this.changeRow(chat, () => {
      const shown = this.rowOf(chat)?.readSeq
      listed = shown !== undefined
      if (shown === undefined || (back ? seq >= shown : seq <= shown)) return null
      return { readSeq: seq, back: seq < (this.chats.get(chat)?.row?.readSeq ?? 0) }
    })
    return listed
  }
  private async toldRow(chat: string): Promise<boolean> {
    for (let row = this.changes(chat)[0]; row; row = this.changes(chat)[0]) {
      const { id, event } = row
      const kept = (await this.cache.outbox()).some((one) => one.id === id)
      const took = kept ? await this.remote.row(chat, event.change) : false
      if (took === null || this.halted()) return false
      const held = this.chats.get(chat)
      const reads = aboutOf(event) === 'readSeq'
      if (took && held?.row) held.row = rowWith(held.row, event.change)
      if (took && reads) this.told.add(chat)
      await this.drop((one) => one.id === id)
      this.say({ t: 'list' })
      if (!reads) unawaited(this.refresh().catch(() => false))
    }
    return true
  }
  pending(chat: string): readonly OutboxRow[] {
    return this.events(chat).filter((row) => !this.settled(row))
  }
  async queue(chat: string, event: Event, draft?: Leaving, holds: readonly string[] = []): Promise<void> {
    const checked = eventOf(event)
    if (!checked) throw new Error(`a ${event.kind} the account would not read`)
    const row = this.owed(chat, checked, holds)
    await this.swap(() => ({ into: [row], also: draft ? [draft.row()] : [], wrote: draft?.wrote }))
    unawaited(this.flush(chat))
  }
  private owed(chat: string, event: OwedRow['event'], holds: readonly string[] = []): OwedRow {
    return { id: event.id, chat, event, madeAt: this.now(), tries: 0, refused: null, holds }
  }
  private swap(pick: () => Swap | Promise<Swap>): Promise<boolean> {
    return this.line('outbox', async () => {
      const { out = [], into = [], also = [], back = false, wrote } = await pick()
      const was = new Map(this.outbox.map((row) => [row.id, row]))
      const changes: CacheChange[] = [
        ...out.map(({ id, holds }): CacheChange => ({ t: 'unqueue', id, holds, back })),
        ...into.map((row) => (was.get(row.id)?.event === row.event ? markOf(row) : ({ t: 'queue', row } as const))),
        ...also,
      ]
      if (!changes.length) return false
      await this.cache.write(changes)
      wrote?.()
      for (const { id } of out) {
        was.delete(id)
        this.placed.delete(id)
      }
      for (const row of into) was.set(row.id, row)
      this.outbox = [...was.values()]
      const went = back ? [] : out.flatMap((row) => row.holds ?? [])
      for (const chat of new Set([...out, ...into].map((row) => row.chat))) this.say({ t: 'outbox', chat, went })
      return true
    })
  }
  rowsAbout(chat: string, message: string): readonly OutboxRow[] {
    return this.pending(chat).filter(
      ({ id, event }) =>
        id === message || postedIn(event) === message || ('target' in event && event.target === message),
    )
  }
  private without(chat: string, event: Delete): Swap {
    const about = this.rowsAbout(chat, event.target)
    const line = about.some((row) => row.id === event.target && !postedIn(row.event))
    if (line) return { out: about }
    return { out: about.some((row) => postedIn(row.event)) ? about : [], into: [this.owed(chat, event)] }
  }
  async takeBack(chat: string, event: Delete): Promise<void> {
    await this.swap(() => this.without(chat, event))
    unawaited(this.flush(chat))
  }
  async unsend(chat: string, choose: () => Promise<{ event: Delete; also: CacheChange[] } | null>): Promise<void> {
    await this.swap(async () => {
      const chosen = await choose()
      return chosen ? { ...this.without(chat, chosen.event), also: chosen.also, back: true } : {}
    })
    unawaited(this.flush(chat))
  }
  holdsRefused(chat: string): boolean {
    return this.events(chat).some((row) => row.refused && asPost(row.event))
  }
  async discard(chat: string, message: string): Promise<void> {
    await this.swap(() => {
      const rows = this.rowsAbout(chat, message)
      const unsent = rows.some((row) => postedIn(row.event) && row.refused)
      return { out: rows.filter((row) => unsent || row.refused) }
    })
  }
  drop(which: (row: OwedRow) => boolean): Promise<unknown> {
    return this.swap(() => ({ out: this.halted() ? [] : this.outbox.filter(which) }))
  }
  owes(message: string): boolean {
    return this.outbox.some((row) => saysEvent(row) && postedIn(row.event) === message)
  }
  get rows(): readonly OutboxRow[] {
    return this.outbox.filter(saysEvent)
  }
  async retry(chat: string, message: string): Promise<void> {
    await this.swap(async () => {
      const rows = this.rowsAbout(chat, message).filter((row) => row.refused)
      const targets = rows.flatMap(({ event }) => (event.kind === 'edit' ? [event.target] : []))
      const there = (await this.cache.messages(chat, targets)).filter((one) => !one.message.deleted)
      const into = rows.map((row): OutboxRow => {
        const { event, refused } = row
        const here = (id: string) => this.owes(id) || there.some((one) => one.message.id === id)
        const lost = event.kind === 'edit' && refused === 'gone' && !here(event.target)
        return { ...row, tries: 0, refused: null, event: (lost ? asPost(event) : null) ?? event }
      })
      return { into }
    })
    unawaited(this.flush(chat))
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
    let later = false
    try {
      while (!this.halted()) {
        await this.drop(this.settled)
        later = !(await this.toldRow(chat))
        if (this.halted()) return
        const open = this.events(chat).filter((row) => !this.placed.has(row.id))
        const coming = new Set(
          open.flatMap((row) => (row.event.kind === 'post' && !row.refused ? [row.event.message] : [])),
        )
        const batch = open
          .filter((row) => !row.refused && !needsOf(row.event).some((one) => coming.has(one)))
          .slice(0, BATCH)
        if (!batch.length) {
          if (later || !this.changes(chat).length) break
          continue
        }
        const answer = await this.remote.post(
          chat,
          batch.map((row) => row.event),
        )
        if (this.halted()) return
        if (answer === null) {
          later = true
          break
        }
        const taken: Event[] = []
        const shut = batch.map(({ id }): Result => ({ id, refused: 'role' }))
        const results = new Map((answer === 'gone' ? shut : answer.results).map((one) => [one.id, one]))
        const asked = new Set(idsOf(batch))
        await this.swap(() => {
          if (this.halted()) return {}
          const out: OutboxRow[] = []
          const into: OutboxRow[] = []
          for (const row of this.events(chat).filter((one) => asked.has(one.id))) {
            const result = results.get(row.id)
            if (!result) {
              later = true
            } else if ('refused' in result && result.refused !== 'rate' && !mayStay(row.event)) {
              out.push(row)
              this.say({ t: 'refused', chat, event: row.event, why: result.refused })
            } else if ('refused' in result) {
              const full = result.refused === 'rate'
              later ||= full
              into.push(full ? { ...row, tries: row.tries + 1 } : { ...row, refused: result.refused })
            } else if (result.seq === 0) {
              out.push(row)
              taken.push(row.event)
            } else if (!this.lists(chat)) {
              out.push(row)
            } else {
              if (row.refused) into.push({ ...row, refused: null })
              this.placed.set(row.id, result.seq)
            }
          }
          if (taken.length) this.say({ t: 'taken', chat, events: taken })
          return { out, into }
        })
        this.say({ t: 'outbox', chat })
        if (later) break
      }
    } catch (error) {
      log('warn', `chats: what waits to be sent waits longer: ${String(error)}`)
      later = true
    } finally {
      this.sending.delete(chat)
    }
    const owed = this.lags(chat) || this.outbox.some((row) => row.chat === chat && this.placed.has(row.id))
    if (owed) await this.sync(chat).catch(() => undefined)
    if (later || this.outbox.some(this.settled)) this.again(chat)
    else if (!this.unfetched.has(chat)) this.retries.get(chat)?.rest()
  }
  private again(chat: string): void {
    if (this.stopped) return
    const retry =
      this.retries.get(chat) ??
      retrying(() => {
        unawaited(this.flush(chat))
        if (this.unfetched.has(chat) && this.lists(chat)) unawaited(this.sync(chat))
      })
    this.retries.set(chat, retry)
    retry.again()
  }
  private readonly settled = ({ id, chat }: OwedRow) =>
    (this.placed.get(id) ?? Infinity) <= (this.chats.get(chat)?.seq ?? 0)
  private settle(chat: string): void {
    unawaited(this.drop(this.settled).catch(() => this.again(chat)))
  }
}
const idsOf = (rows: readonly OwedRow[]) => rows.map((row) => row.id)
const aboutOf = ({ change }: RowChange) =>
  'readSeq' in change ? 'readSeq' : 'notify' in change ? 'notify' : 'category'
function rowWith(row: ChatRow, change: RowChange['change']): ChatRow {
  if (!('readSeq' in change)) return { ...row, ...change }
  const readSeq = change.back ? change.readSeq : Math.max(row.readSeq, change.readSeq)
  return { ...row, readSeq, mentions: readSeq >= row.lastSeq ? 0 : row.mentions }
}
const sameWho = (one: readonly Who[], other: readonly Who[]) =>
  one.length === other.length && one.every((who) => other.includes(who))
const mayStay = (event: Event) => event.kind === 'delete' || asPost(event) !== null
function unlisted(id: string, was: ChatRow | null | undefined): ChatRow {
  return {
    id,
    space: was?.space ?? '',
    ...(was?.name ? { name: was.name } : {}),
    role: 'read',
    members: 0,
    lastSeq: 0,
    lastAt: was?.lastAt ?? null,
    lastBy: null,
    readSeq: 0,
    mentions: 0,
    notify: null,
    mutedUntil: null,
    meta: { topic: '', posting: 'writers', slowmode: 0 },
  }
}
function rowAfter(row: ChatRow, fresh: readonly Logged[], seq: number, me: Who | null): ChatRow {
  let { meta, readSeq } = row
  for (const event of fresh) {
    if (event.kind === 'meta') meta = metaWith(meta, event)
    if (event.kind === 'post' && event.author === me) readSeq = Math.max(readSeq, event.seq)
  }
  const last = fresh.at(-1)
  const newest = last && seq > row.lastSeq ? { lastSeq: seq, lastAt: last.at, lastBy: last.author } : {}
  return { ...row, meta, readSeq, ...newest }
}
function markOf(row: OwedRow): CacheChange {
  return { t: 'mark', id: row.id, tries: row.tries, refused: row.refused }
}
function needsOf(event: Event): string[] {
  const post = event.kind === 'schedule' ? event.post : event.kind === 'post' ? event : null
  if (post) return [post.parent, post.quote].filter((one): one is string => one !== undefined)
  return 'target' in event ? [event.target] : []
}
function mayChange(event: Logged, ids: ReadonlySet<string>): boolean {
  if (event.kind === 'post') return event.parent !== undefined && ids.has(event.parent)
  return event.kind === 'delete' || ('target' in event && ids.has(event.target))
}
function keptOf(page: StatePage, messages: readonly Message[]): Kept[] {
  return messages.map((message) => ({ message, upto: page.seq }))
}
