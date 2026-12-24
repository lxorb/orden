import type { Event, Logged, Message, Post, Who } from '@orden/chats'
import { hiddenEvent, seenBy } from '@orden/chats/hidden'
import { EVENTS_A_MINUTE, MOST_BEHIND, MOST_PAGE, TYPING_EVERY } from '@orden/chats/limits'
import { clientFrameOf, isWho, messageOf, type Refusal, type ServerFrame } from '@orden/chats/wire'
import { BEAT, BEAT_ANSWER } from '@orden/sync-core'
import {
  amended,
  among,
  closedBack,
  isObject,
  OPEN_HEADER,
  openAnswer,
  openIn,
  sweepOpened,
  note,
  askHub,
  ASK_SIGNINS_EVERY,
  inRounds,
  SIGNED_OUT,
  stillSignedIn,
  steadyEnv,
  turns,
  type Env,
} from '../../../sync-server/src/api'
import { noteUnusedBy } from '../../../sync-server-engine/src/api'
import {
  admit,
  type Asker,
  type Effects,
  type EventRow,
  INVALID,
  loggedOf,
  metaOf,
  paced,
  place,
  placedEvent,
  RATE,
  withdraw,
  readMeta,
  ROLE,
  setMeta,
} from './placing'
import { askChat, NO_SUCH_CHAT } from './ask'
import { dueBy, filesHeldBy, filesOf, heldAs, heldBy, hold, letGo, nextDue, postIn, settle, tryLater } from './held'
import { pushPost } from './push'
import { blockedBy, blockersOf, hubIdOf, reachByToken, type Reacher, reaching } from './reach'
import { SCHEMA } from './schema'
export type ChatAsk =
  | 'join'
  | 'send'
  | 'events'
  | 'state'
  | 'message'
  | 'search'
  | 'read'
  | 'scheduled'
  | 'revoke'
  | 'erase'
  | 'profile'
  | 'open'
  | 'held-files'
export type Person = Asker & { id: string; guest: boolean }
type Sender = Omit<Person, 'role'>
interface Attached extends Person {
  login?: string
  hello: boolean
  typedAt: number
  unseen: boolean
}
export type Answer = Extract<ServerFrame, { t: 'placed' } | { t: 'refused' }>
interface Placed {
  logged: Logged
  effects: Effects
  blockers: ReadonlySet<string>
  people: readonly Reacher[]
}
interface OwedPoke extends Record<string, SqlStorageValue> {
  id: string
  mention: number
  read_seq: number
  mentions: number
}
type Verdict = { t: 'placed'; seq: number; at: number } | { t: 'refused'; error: Refusal }
interface Done {
  answer: Verdict
  freed?: readonly string[]
  placed?: Placed
}
export interface Candidates {
  words: readonly string[]
  authors: readonly Who[] | null
  pinned: boolean
  mentions: boolean
  replies: boolean
  since: number
  until: number
  before: number
}
const MOST_MESSAGES = 1000
const MOST_PAGE_BYTES = 4 * 1024 * 1024
const MOST_CANDIDATES = 1000
const FLUSH_EVERY = 1000
const POKE_EVERY = 2000
const OWED_POKES = `select p.id, p.mention, coalesce(m.read_seq, 0) as read_seq,
    (select count(*) from mentioned n where n.who = m.who and n.seq > m.read_seq) as mentions
  from pokes p left join members m on m.who in ('user:' || p.id, 'guest:' || p.id)
  where p.seq is not null and p.sent_at <= ?`
const POKED = `update pokes set sent_at = ?, seq = case when at is null then seq end,
    mention = case when at is null then mention else 0 end, at = null
  where id = ?`
const NAMES_FILE = `select 1 from messages m
  where m.deleted = 0
    and (json_extract(m.json, '$.preview.picture') = ?1
         or exists (select 1 from json_each(m.json, '$.files') f
                     where json_extract(f.value, '$.hash') = ?1
                        or json_extract(f.value, '$.preview') = ?1))
  limit 1`
function attachedTo(socket: WebSocket): Attached | null {
  const one: unknown = socket.deserializeAttachment()
  if (!isObject(one) || !isWho(one.who) || typeof one.id !== 'string') return null
  return {
    who: one.who,
    id: one.id,
    guest: one.guest === true,
    role: one.role === 'owner' || one.role === 'write' ? one.role : 'read',
    ...(typeof one.device === 'string' && one.device ? { device: one.device } : {}),
    ...(typeof one.login === 'string' && one.login ? { login: one.login } : {}),
    hello: one.hello === true,
    typedAt: typeof one.typedAt === 'number' ? one.typedAt : 0,
    unseen: one.unseen === true,
  }
}
const amend = (socket: WebSocket, change: Partial<Attached>) => amended(socket, attachedTo, change)
function say(socket: WebSocket, frame: ServerFrame): void {
  try {
    socket.send(JSON.stringify(frame))
  } catch {
    // Closing or closed.
  }
}
function wholeIn(value: string | null): number | null {
  if (value === null || !/^\d{1,16}$/.test(value)) return null
  return Number(value)
}
const placedAt = (seq: number, at: number): Verdict => ({ t: 'placed', seq, at })
const refusedAs = (error: Refusal): Verdict => ({ t: 'refused', error })
export class ChatLog implements DurableObject {
  private leaving: Promise<void> | null = null
  private readonly under = new Set<Promise<unknown>>()
  private signInsAskedAt = 0
  private readonly inTurn = turns()
  private readonly followsInTurn = turns()
  private readonly env: Env
  constructor(
    private readonly ctx: DurableObjectState,
    env: Env,
  ) {
    this.env = steadyEnv(env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT_ANSWER))
    if (this.started()) this.sql.exec(SCHEMA)
  }
  private get sql(): SqlStorage {
    return this.ctx.storage.sql
  }
  private started(): boolean {
    return this.sql.exec("select 1 from sqlite_master where name = 'meta'").toArray().length > 0
  }
  private async start(chat: string): Promise<void> {
    if (this.started()) return
    await this.inTurn(async () => {
      const row = await this.env.DB.prepare('select 1 as yes from chats where id = ?').bind(chat).first()
      if (row) this.sql.exec(SCHEMA)
    })
  }
  private async inside<T>(work: () => Promise<T>): Promise<T | null> {
    if (this.leaving || !this.started()) return null
    const under = work()
    this.under.add(under)
    return await under.finally(() => this.under.delete(under))
  }
  async fetch(request: Request): Promise<Response> {
    const headers = request.headers
    const ask = (headers.get('x-orden-chat-ask') ?? '') as ChatAsk
    if (ask === 'erase') {
      this.leaving ??= this.erase().finally(() => {
        this.leaving = null
      })
      await this.leaving
      return new Response(null, { status: 204 })
    }
    if (ask === 'open') return openAnswer(this.hasSocketOf(headers.get(OPEN_HEADER) ?? ''))
    if (ask === 'revoke') {
      return await this.inTurn(() => this.revoke(headers.get('x-orden-revoked') ?? '', headers.get('x-orden-role')))
    }
    await this.start(headers.get('x-orden-chat') ?? '')
    return (await this.inside(() => this.answer(ask, request))) ?? new Response(NO_SUCH_CHAT, { status: 404 })
  }
  private async answer(ask: Exclude<ChatAsk, 'erase' | 'open' | 'revoke'>, request: Request): Promise<Response> {
    const headers = request.headers
    if (ask === 'held-files') {
      return Response.json({ hashes: filesHeldBy(this.sql, headers.get('x-orden-held-by') ?? '') })
    }
    await this.askSignIns()
    if (ask === 'profile') {
      const who = headers.get('x-orden-profile')
      if (isWho(who)) {
        this.seenAs(who, headers.get('x-orden-unseen'))
        this.everyone({ t: 'profile', who })
      }
      return new Response(null, { status: 204 })
    }
    this.remember(headers.get('x-orden-chat'), headers.get('x-orden-space'))
    const query = new URL(request.url).searchParams
    const person = personOf(headers)
    if (ask === 'events') return Response.json(this.eventsPage(query, await blockedBy(this.env, person)))
    if (ask === 'state') return Response.json(this.statePage(query, await blockedBy(this.env, person)))
    if (ask === 'message') return Response.json({ message: this.messageById(query.get('id')) })
    if (ask === 'search') {
      const hides = await blockedBy(this.env, person)
      return Response.json(this.candidates(await request.json(), hides))
    }
    if (!person) return new Response('nobody', { status: 400 })
    switch (ask) {
      case 'join': {
        const pair = new WebSocketPair()
        await this.enter(pair[1], person, headers.get('x-orden-login') ?? undefined)
        return new Response(null, { status: 101, webSocket: pair[0] })
      }
      case 'send': {
        const { events } = await request.json<{ events: Event[] }>()
        const results = []
        for (const event of events) results.push(resultOf(await this.take(person, event, null)))
        return Response.json({ results })
      }
      case 'read': {
        const body = await request.json<{ seq: number; back?: boolean }>()
        await this.read(person.who, body.seq, body.back === true, null)
        return Response.json({ seq: this.readPlace(person.who) })
      }
      case 'scheduled':
        return Response.json({ scheduled: this.scheduledOf(person.who) })
      default:
        return new Response('not something a chat does', { status: 400 })
    }
  }
  private remember(chat: string | null, space: string | null): void {
    if (chat && readMeta(this.sql, 'chat') !== chat) setMeta(this.sql, 'chat', chat)
    if (space && readMeta(this.sql, 'space') !== space) setMeta(this.sql, 'space', space)
  }
  async enter(server: WebSocket, person: Person, login?: string): Promise<void> {
    await this.writeSocketRow(person.id)
    const unseen = !person.guest && (await this.unseenNow(person.id))
    this.ctx.acceptWebSocket(server, [person.who])
    const attached: Attached = { ...person, ...(login ? { login } : {}), hello: false, typedAt: 0, unseen }
    server.serializeAttachment(attached)
    try {
      await this.writeSocketRow(person.id)
    } catch (error) {
      server.close(1011, 'try again')
      throw error
    }
    this.ctx.waitUntil(this.sweep().catch(this.failing('sweep')))
    this.sayHere()
  }
  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message === 'string') await this.inside(() => this.hear(socket, message))
  }
  private async hear(socket: WebSocket, message: string): Promise<void> {
    if ((await this.askSignIns()).has(socket)) return
    const me = attachedTo(socket)
    if (!me) return
    const frame = clientFrameOf(message)
    if (!frame) {
      say(socket, { t: 'refused', id: null, error: INVALID })
      return
    }
    switch (frame.t) {
      case 'hello':
        await this.hello(socket, me, frame.since ?? 0)
        break
      case 'send':
        say(socket, await this.take(me, frame.event, socket))
        break
      case 'typing':
        this.typing(socket, me, frame.parent)
        break
      case 'read':
        await this.read(me.who, frame.seq, false, socket)
        break
    }
  }
  async webSocketClose(socket: WebSocket): Promise<void> {
    await closedBack(socket, () => this.gone(socket))
  }
  async webSocketError(socket: WebSocket): Promise<void> {
    await this.gone(socket)
  }
  private async gone(socket: WebSocket): Promise<void> {
    const me = attachedTo(socket)
    if (!me) return
    const others = this.ctx.getWebSockets(me.who).some((one) => one !== socket)
    if (!others) await this.forgetSocketRow(me.id)
    this.sayHere(socket)
  }
  private async hello(socket: WebSocket, me: Attached, since: number): Promise<void> {
    amend(socket, { hello: true })
    const hides = (await blockedBy(this.env, me).catch(this.failing('blocks'))) ?? new Set<Who>()
    const head = this.head()
    if (since < head && head - since > MOST_BEHIND) {
      say(socket, { t: 'behind', seq: head })
    } else {
      let after = since
      while (after < head) {
        const rows = this.sql
          .exec<EventRow>('select * from events where seq > ? order by seq limit ?', after, MOST_PAGE)
          .toArray()
        if (!rows.length) break
        const events = rows.map(loggedOf).filter((one) => !hiddenEvent(one, (who) => hides.has(who)))
        if (events.length) say(socket, { t: 'events', events })
        after = rows[rows.length - 1]?.seq ?? head
      }
    }
    say(socket, { t: 'here', who: this.here() })
  }
  private async unseenNow(user: string): Promise<boolean> {
    const held = await this.env.DB.prepare('select availability from users where id = ?')
      .bind(user)
      .first<{ availability: string }>()
    return held?.availability === 'offline'
  }
  private seenAs(who: Who, said: string | null): void {
    if (said !== 'yes' && said !== 'no') return
    const unseen = said === 'yes'
    let changed = false
    for (const socket of this.ctx.getWebSockets(who)) {
      const them = attachedTo(socket)
      if (!them || them.unseen === unseen) continue
      amend(socket, { unseen })
      changed = true
    }
    if (changed) this.sayHere()
  }
  private typing(socket: WebSocket, me: Attached, parent: string | undefined): void {
    if (me.unseen || me.role === 'read' || (me.role === 'write' && metaOf(this.sql).posting === 'owner')) return
    const now = Date.now()
    if (now - me.typedAt < TYPING_EVERY) return
    amend(socket, { typedAt: now })
    const frame: ServerFrame = { t: 'typing', who: me.who, ...(parent ? { parent } : {}) }
    for (const other of this.ctx.getWebSockets()) {
      const them = attachedTo(other)
      if (other !== socket && them?.hello && them.who !== me.who) say(other, frame)
    }
  }
  private here(leaving?: WebSocket): Who[] {
    const who = new Set<Who>()
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === leaving) continue
      const one = attachedTo(socket)
      if (one && !one.unseen) who.add(one.who)
    }
    return [...who]
  }
  private sayHere(leaving?: WebSocket): void {
    const frame: ServerFrame = { t: 'here', who: this.here(leaving) }
    for (const socket of this.ctx.getWebSockets()) {
      if (socket !== leaving && attachedTo(socket)?.hello) say(socket, frame)
    }
  }
  private everyone(frame: ServerFrame, hears: (them: Attached, socket: WebSocket) => boolean = () => true): void {
    for (const socket of this.ctx.getWebSockets()) {
      const them = attachedTo(socket)
      if (them?.hello && hears(them, socket)) say(socket, frame)
    }
  }
  async take(sender: Sender, event: Event, from: WebSocket | null): Promise<Answer> {
    const { answer } = await this.oneByOne(sender.who, () => this.decide(sender, event, from))
    return { ...answer, id: event.id }
  }
  private async oneByOne<D extends Done | null>(who: Who, decide: () => Promise<D>): Promise<D> {
    const { done, followed } = await this.inTurn(async () => {
      const done = await decide()
      return { done, followed: done && this.followsInTurn(() => this.follow(who, done)) }
    })
    await followed
    return done
  }
  private async decide(sender: Sender, event: Event, from: WebSocket | null): Promise<Done> {
    const sql = this.sql
    const at = Date.now()
    const now = event.kind === 'schedule' ? event.post : event
    const had = placedEvent(sql, now, sender.who)
    if (had) return { answer: placedAt(had.seq, had.at) }
    const held = heldAs(sql, event.id)
    if (held) return { answer: placedAt(0, held.send_at) }
    if (event.kind === 'delete') {
      const freed = letGo(sql, sender.who, event.target)
      if (freed) {
        withdraw(sql, event.target, sender.who)
        return { answer: placedAt(0, at), freed }
      }
    }
    if (!paced(sql, sender.who, 'events', EVENTS_A_MINUTE, 60_000, at)) return { answer: refusedAs(RATE) }
    const [people, blockers, holdsFiles] = await Promise.all([
      this.people(),
      blockersOf(this.env, sender.who),
      this.holds(sender, event),
    ])
    const role = people.find((one) => one.who === sender.who)?.role
    if (!role) return { answer: refusedAs(ROLE) }
    const done = this.ctx.storage.transactionSync((): Done => {
      const asker = { ...sender, role }
      const refused = admit(sql, event, asker, at)
      if (refused === 'settled') return { answer: placedAt(0, at) }
      if (refused) return { answer: refusedAs(refused) }
      if (!holdsFiles) return { answer: refusedAs(INVALID) }
      if (event.kind === 'schedule' && event.sendAt > at + FLUSH_EVERY) {
        return { answer: placedAt(0, event.sendAt), freed: hold(sql, asker, event) }
      }
      const { logged, effects } = place(sql, now, asker, at)
      const freed = (now.kind === 'post' ? letGo(sql, sender.who, now.message, now) : null) ?? []
      this.noted(logged, effects, blockers, people)
      return {
        answer: placedAt(logged.seq, logged.at),
        freed,
        placed: { logged, effects, blockers, people },
      }
    })
    if (done.placed) this.spread(done.placed, from)
    return done
  }
  private spread({ logged, blockers, people }: Placed, from: WebSocket | null): void {
    const reached = new Set(people.map((one) => one.who))
    const hidden = hiddenEvent(logged, () => true) ? blockers : new Set<string>()
    this.everyone(
      { t: 'events', events: [logged] },
      (them, socket) => socket !== from && reached.has(them.who) && (them.guest || !hidden.has(them.id)),
    )
  }
  private async follow(who: Who, { freed, placed }: Done): Promise<void> {
    if (!freed) return
    await this.heldNoMore(who, freed)
    if (placed) await this.after(placed)
    else this.sayScheduled(who)
    await this.plan()
  }
  private noted(logged: Logged, effects: Effects, blockers: ReadonlySet<string>, people: readonly Reacher[]): void {
    this.flushSoon()
    if (logged.kind !== 'post' && logged.kind !== 'delete') return
    if (logged.kind === 'delete') this.callOff(logged.target)
    const called = logged.kind === 'post' ? this.call(logged, effects, blockers, people) : new Set<Who>()
    const named = new Set([...called].map(hubIdOf))
    for (const { id, guest } of people) if (guest || !blockers.has(id)) this.owePoke(id, named.has(id))
  }
  private callOff(message: string): void {
    const called = this.sql.exec<{ who: Who }>(
      `delete from mentioned where seq in (select seq from events where message = ? and kind = 'post') returning who`,
      message,
    )
    for (const { who } of called.toArray()) this.sql.exec('update members set dirty = 1 where who = ?', who)
  }
  private call(
    logged: Logged,
    effects: Effects,
    blockers: ReadonlySet<string>,
    people: readonly Reacher[],
  ): ReadonlySet<Who> {
    const sql = this.sql
    const called = new Set<Who>()
    for (const one of effects.called) {
      if (one === 'here' || one === 'everyone') for (const person of people) called.add(person.who)
      else called.add(one)
    }
    if (effects.answered) called.add(effects.answered)
    called.delete(logged.author)
    for (const id of blockers) called.delete(`user:${id}`)
    for (const who of called) {
      sql.exec('insert or ignore into mentioned (who, seq) values (?, ?)', who, logged.seq)
      sql.exec('insert into members (who, dirty) values (?, 1) on conflict(who) do update set dirty = 1', who)
    }
    sql.exec(
      `insert into members (who, read_seq, dirty) values (?, ?, 1)
       on conflict(who) do update set read_seq = max(read_seq, excluded.read_seq), dirty = 1`,
      logged.author,
      logged.seq,
    )
    return called
  }
  private async after({ logged, effects, people }: Placed): Promise<void> {
    await this.keepFiles(effects, logged.at)
      .then(() => this.freeFiles(effects))
      .catch(this.failing('files'))
    if (logged.kind !== 'post') return
    this.ctx.waitUntil(this.push(logged, effects, people).catch(this.failing('push')))
  }
  private async holds(person: Sender, event: Event): Promise<boolean> {
    const post = event.kind === 'schedule' ? event.post : event
    if (post.kind !== 'post' && post.kind !== 'edit') return true
    const hashes = [...new Set(filesOf(post))]
    if (hashes.length && person.guest) return false
    const held = await among(
      this.env,
      hashes,
      'select distinct hash from blobs where user_id = ?2 and hash in (select value from json_each(?1))',
      person.id,
    )
    return held.length === hashes.length
  }
  private async heldNoMore(who: Who, hashes: readonly string[]): Promise<void> {
    if (!hashes.length || who.startsWith('guest:')) return
    await noteUnusedBy(this.env, hubIdOf(who), hashes, Date.now()).run().catch(this.failing('held'))
  }
  private sayScheduled(who: Who): void {
    this.everyone({ t: 'scheduled' }, (them) => them.who === who)
  }
  private scheduledOf(who: Who) {
    return heldBy(this.sql, who).flatMap((one) => {
      const post = postIn(one)
      if (!post) return []
      return [{ id: one.id, sendAt: one.send_at, post, ...(one.refused ? { refused: one.refused as Refusal } : {}) }]
    })
  }
  private async placeDue(now: number): Promise<void> {
    if (!this.chatId()) return
    for (const { id, author } of dueBy(this.sql, now)) {
      await this.oneByOne(author as Who, () => this.placeHeld(id, now))
    }
  }
  private async placeHeld(id: string, now: number): Promise<Done | null> {
    const one = heldAs(this.sql, id)
    if (!one) return null
    try {
      const post = postIn(one)
      if (!post) throw new Error(`scheduled post ${id} does not read as a post, so it waits unplaced`)
      const who = one.author as Who
      const sender = { who, id: hubIdOf(who), guest: who.startsWith('guest:') }
      const done = await this.decide({ ...sender, ...(one.device ? { device: one.device } : {}) }, post, null)
      settle(this.sql, one, now, done.answer.t === 'refused' ? done.answer.error : null)
      if (!done.placed) this.sayScheduled(who)
      return done
    } catch (error) {
      this.failing('scheduled')(error)
      tryLater(this.sql, id, now)
      return null
    }
  }
  private last() {
    return this.sql
      .exec<{ seq: number; at: number; author: string }>('select seq, at, author from events order by seq desc limit 1')
      .toArray()[0]
  }
  private head(): number {
    return this.last()?.seq ?? 0
  }
  private readPlace(who: Who): number {
    return (
      this.sql.exec<{ read_seq: number }>('select read_seq from members where who = ?', who).toArray()[0]?.read_seq ?? 0
    )
  }
  private mentionsOf(who: Who): number {
    return this.sql
      .exec<{ many: number }>(
        'select count(*) as many from mentioned where who = ? and seq > ?',
        who,
        this.readPlace(who),
      )
      .one().many
  }
  async read(who: Who, seq: number, back: boolean, from: WebSocket | null): Promise<void> {
    const sql = this.sql
    const to = Math.min(seq, this.head())
    const was = this.readPlace(who)
    if (to > was || (to < was && back)) {
      sql.exec(
        `insert into members (who, read_seq, dirty) values (?, ?, 1)
         on conflict(who) do update set read_seq = excluded.read_seq, dirty = 1`,
        who,
        to,
      )
      sql.exec('delete from mentioned where who = ? and seq <= ?', who, Math.min(to, was))
      this.flushSoon()
      const frame: ServerFrame = { t: 'read', who, seq: to }
      for (const socket of this.ctx.getWebSockets(who)) {
        if (socket !== from && attachedTo(socket)?.hello) say(socket, frame)
      }
    }
    this.owePoke(hubIdOf(who))
    await this.plan()
  }
  private eventsPage(query: URLSearchParams, hides: ReadonlySet<Who>) {
    const limit = Math.max(1, Math.min(wholeIn(query.get('limit')) ?? 200, MOST_PAGE))
    const after = wholeIn(query.get('after')) ?? 0
    const events: Logged[] = []
    let upto: number | undefined
    for (const row of this.sql.exec<EventRow>('select * from events where seq > ? order by seq', after)) {
      if (events.length === limit) return { events, more: true, upto, hides: [...hides] }
      const one = loggedOf(row)
      if (!hiddenEvent(one, (who) => hides.has(who))) events.push(one)
      upto = one.seq
    }
    return { events, more: false, upto, hides: [...hides] }
  }
  private messageById(id: string | null): Message | null {
    if (!id) return null
    const row = this.sql.exec<{ json: string }>('select json from messages where id = ?', id).toArray()[0]
    return row ? messageOf(JSON.parse(row.json)) : null
  }
  private statePage(query: URLSearchParams, hides: ReadonlySet<Who>) {
    const limit = Math.max(1, Math.min(wholeIn(query.get('limit')) ?? MOST_MESSAGES, MOST_MESSAGES))
    const before = wholeIn(query.get('before')) ?? Number.MAX_SAFE_INTEGER
    const parent = query.get('parent')
    const head = this.head()
    const rows = this.sql
      .exec<{ seq: number; json: string }>(
        `select seq, json from messages where seq < ? and (deleted = 0 or replies > 0)
            and (? is null or parent = ?)
          order by seq desc limit ?`,
        before,
        parent,
        parent,
        limit + 1,
      )
      .toArray()
    const messages: Message[] = []
    let bytes = 0
    let read = 0
    let last: number | null = null
    for (const row of rows.slice(0, limit)) {
      bytes += row.json.length
      if (bytes > MOST_PAGE_BYTES && read) break
      read += 1
      last = row.seq
      const message = messageOf(JSON.parse(row.json))
      if (message) messages.push(message)
    }
    const more = read < rows.length
    return {
      messages: this.seenWithout(messages, hides),
      meta: metaOf(this.sql),
      seq: head,
      next: more ? last : null,
      hides: [...hides],
    }
  }
  private seenWithout(messages: readonly Message[], hides: ReadonlySet<Who>): Message[] {
    if (!hides.size) return [...messages]
    const seen = seenBy((who) => hides.has(who))
    const parents = messages.filter((one) => one.replies > 0).map((one) => one.id)
    const replies = new Map(
      this.sql
        .exec<{ parent: string; many: number; last: number }>(
          `select parent, count(*) as many, max(at) as last from messages
            where deleted = 0 and parent in (select value from json_each(?1))
              and author not in (select value from json_each(?2))
            group by parent`,
          JSON.stringify(parents),
          JSON.stringify([...hides]),
        )
        .toArray()
        .map((one) => [one.parent, one] as const),
    )
    return messages.flatMap((message) => {
      const shown = seen(message)
      if (!shown || !message.replies) return shown ? [shown] : []
      const counted = replies.get(message.id)
      if (counted) return [{ ...shown, replies: counted.many, lastReplyAt: counted.last }]
      if (message.deleted) return []
      const none = { ...shown, replies: 0 }
      delete none.lastReplyAt
      return [none]
    })
  }
  candidates({ words, authors, since, until, before, ...only }: Candidates, hides: ReadonlySet<Who>) {
    const parts = words.flatMap((one) => one.split(/[^\p{L}\p{N}]+/u)).filter(Boolean)
    const said = parts.slice(0, 20).map((one) => `"${one}"*`)
    const rows = this.sql
      .exec<{ seq: number; json: string }>(
        `select m.seq, m.json from messages m
          where m.deleted = 0 and m.seq < ? and m.at >= ? and m.at < ?
            ${only.pinned ? "and json_extract(m.json, '$.pinned')" : ''}
            ${only.mentions ? "and json_array_length(m.json, '$.mentions') > 0" : ''}
            ${only.replies ? 'and m.parent is not null' : ''}
            ${authors ? 'and m.author in (select value from json_each(?))' : ''}
            ${said.length ? 'and m.seq in (select rowid from words where words match ?)' : ''}
          order by m.seq desc limit ?`,
        before,
        since,
        until,
        ...(authors ? [JSON.stringify(authors)] : []),
        ...(said.length ? [said.join(' ')] : []),
        MOST_CANDIDATES,
      )
      .toArray()
    const messages = rows.flatMap((row) => messageOf(JSON.parse(row.json)) ?? [])
    return {
      messages: this.seenWithout(messages, hides),
      next: rows.length === MOST_CANDIDATES ? rows.at(-1)?.seq : undefined,
    }
  }
  private chatId(): string | null {
    return this.started() ? readMeta(this.sql, 'chat') : null
  }
  private failing(what: string): (error: unknown) => undefined {
    return (error) => {
      note(`chat ${this.chatId()} ${what}`, error, null)
      return undefined
    }
  }
  private flushSoon(): void {
    const sql = this.sql
    if (readMeta(sql, 'flush_at') !== null) return
    const last = Number(readMeta(sql, 'flushed_at') ?? 0)
    setMeta(sql, 'flush_at', String(Math.max(Date.now(), last + FLUSH_EVERY)))
  }
  private async flush(): Promise<void> {
    const chat = this.chatId()
    const sql = this.sql
    if (!chat) return
    const began = Date.now()
    setMeta(sql, 'flushed_at', String(began))
    setMeta(sql, 'flush_again', String(began + FLUSH_EVERY))
    setMeta(sql, 'flush_at', null)
    const head = this.last()
    const meta = metaOf(sql)
    const dirty = sql
      .exec<{ who: string; read_seq: number }>('select who, read_seq from members where dirty > 0 limit 200')
      .toArray()
    for (const { who } of dirty) sql.exec('update members set dirty = 2 where who = ?', who)
    await this.env.DB.batch([
      this.env.DB.prepare(
        `update chats set last_seq = ?, last_at = ?, last_by = ?, topic = ?, posting = ?,
           slowmode = ? where id = ?`,
      ).bind(head?.seq ?? 0, head?.at ?? null, head?.author ?? null, meta.topic, meta.posting, meta.slowmode, chat),
      ...dirty
        .filter((one) => !one.who.startsWith('program:'))
        .map((one) =>
          this.env.DB.prepare(
            `insert into chat_reads (chat_id, who, read_seq, mentions) select id, ?2, ?3, ?4 from chats where id = ?1
             on conflict(chat_id, who) do update
               set read_seq = excluded.read_seq, mentions = excluded.mentions`,
          ).bind(chat, hubIdOf(one.who), one.read_seq, this.mentionsOf(one.who as Who)),
        ),
    ])
    for (const { who } of dirty) sql.exec('update members set dirty = 0 where who = ? and dirty = 2', who)
    setMeta(sql, 'flush_again', null)
    if (dirty.length === 200) await this.flush()
  }
  private flushDue(): number | null {
    return this.sql
      .exec<{ at: number | null }>(
        `select min(cast(value as integer)) as at from meta where key in ('flush_at', 'flush_again')`,
      )
      .one().at
  }
  private async keepFiles(effects: Effects, at: number): Promise<void> {
    const chat = this.chatId()
    if (!chat || !effects.files.length) return
    const rows = effects.files.flatMap((file) => [
      { hash: file.hash, size: file.size, type: file.type, name: file.name },
      ...(file.preview ? [{ hash: file.preview, size: 0, type: 'image/webp', name: file.name }] : []),
    ])
    await this.env.DB.batch(
      rows.map((one) =>
        this.env.DB.prepare(
          `insert into chat_files (chat_id, hash, size, type, name, at) values (?, ?, ?, ?, ?, ?)
           on conflict(chat_id, hash) do nothing`,
        ).bind(chat, one.hash, one.size, one.type, one.name, at),
      ),
    )
  }
  private async freeFiles(effects: Effects): Promise<void> {
    const chat = this.chatId()
    if (!chat || !effects.freed.length) return
    const hashes = effects.freed.flatMap((file) => (file.preview ? [file.hash, file.preview] : [file.hash]))
    const loose = hashes.filter((hash) => !this.sql.exec(NAMES_FILE, hash).toArray().length)
    if (!loose.length) return
    const poster = effects.freedBy
    await this.env.DB.batch([
      ...(poster && !poster.startsWith('guest:') ? [noteUnusedBy(this.env, hubIdOf(poster), loose, Date.now())] : []),
      this.env.DB.prepare('delete from chat_files where chat_id = ? and hash in (select value from json_each(?))').bind(
        chat,
        JSON.stringify(loose),
      ),
    ])
  }
  private async people(): Promise<Reacher[]> {
    const chat = this.chatId()
    return chat ? await reaching(this.env, chat) : []
  }
  private async push(logged: Logged & Post, effects: Effects, people: readonly Reacher[]): Promise<void> {
    const chat = this.chatId()
    const space = readMeta(this.sql, 'space')
    if (!chat || !space) return
    await pushPost(
      this.env,
      {
        chat,
        space,
        logged,
        named: effects.called.filter(isWho),
        everyone: effects.called.includes('everyone'),
        answered: effects.answered,
        reachers: people,
        open: new Set(this.here().map(hubIdOf)),
      },
      Date.now(),
    )
  }
  private owePoke(id: string, mention = false): void {
    const seq = this.head()
    if (!seq) return
    this.sql.exec(
      `insert into pokes (id, seq, mention) values (?, ?, ?)
       on conflict(id) do update set seq = excluded.seq, at = null, mention = max(mention, excluded.mention)`,
      id,
      seq,
      mention ? 1 : 0,
    )
  }
  private async tellDue(now: number): Promise<void> {
    const due = this.flushDue()
    if (due !== null && due > now) return
    this.sql.exec('update pokes set at = ? where seq is not null and sent_at <= ?', now, now - POKE_EVERY)
    if (due !== null) await this.flush()
    const chat = this.chatId()
    const last = this.last()
    if (!chat || !last) return
    await inRounds(this.sql.exec<OwedPoke>(OWED_POKES, now - POKE_EVERY).toArray(), async (one) => {
      const heard = await askHub(this.env, one.id, 'chat', {
        'x-orden-chat': chat,
        'x-orden-seq': String(last.seq),
        'x-orden-at': String(last.at),
        'x-orden-by': last.author,
        'x-orden-mention': one.mention === 1 ? 'yes' : 'no',
        'x-orden-read': String(one.read_seq),
        'x-orden-mentions': String(one.mentions),
      })
      this.sql.exec(heard ? POKED : 'update pokes set sent_at = ? where id = ?', now, one.id)
    })
  }
  async alarm(): Promise<void> {
    await this.inside(() => this.doDue())
  }
  private async doDue(): Promise<void> {
    await this.askSignIns()
    const now = Date.now()
    await this.placeDue(now).catch(this.failing('scheduled'))
    await this.followsInTurn(async () => {
      await this.tellDue(now).catch(this.failing('flush'))
      await this.plan()
    })
  }
  private async plan(): Promise<void> {
    const sql = this.sql
    const poke = sql.exec<{ at: number | null }>('select min(sent_at) as at from pokes where seq is not null').one().at
    const times = [this.flushDue() ?? (poke === null ? null : poke + POKE_EVERY), nextDue(sql)].filter(
      (one): one is number => one !== null && Number.isFinite(one),
    )
    if (!times.length) {
      await this.ctx.storage.deleteAlarm()
      return
    }
    const soonest = times.reduce((low, one) => Math.min(low, one), Infinity)
    await this.ctx.storage.setAlarm(Math.max(soonest, Date.now()))
  }
  private async askSignIns(): Promise<Set<WebSocket>> {
    const closed = new Set<WebSocket>()
    const now = Date.now()
    if (now - this.signInsAskedAt < ASK_SIGNINS_EVERY) return closed
    this.signInsAskedAt = now
    const sockets = this.ctx.getWebSockets()
    const logins = sockets.flatMap((one) => attachedTo(one)?.login ?? [])
    if (!logins.length) return closed
    const live = await stillSignedIn(this.env, logins).catch(() => null)
    if (!live) return closed
    for (const socket of sockets) {
      const login = attachedTo(socket)?.login
      if (login === undefined || live.has(login)) continue
      socket.close(SIGNED_OUT, 'signed out')
      closed.add(socket)
    }
    await this.askAccess(sockets, closed)
    if (!closed.size) return closed
    const gone = new Set([...closed].flatMap((one) => attachedTo(one)?.id ?? []))
    for (const socket of sockets) {
      if (!closed.has(socket)) gone.delete(attachedTo(socket)?.id ?? '')
    }
    for (const id of gone) await this.forgetSocketRow(id)
    for (const socket of sockets) {
      if (!closed.has(socket) && attachedTo(socket)?.hello) {
        say(socket, { t: 'here', who: this.here().filter((one) => !this.closedWho(closed, one)) })
      }
    }
    return closed
  }
  private async askAccess(sockets: WebSocket[], closed: Set<WebSocket>): Promise<void> {
    const chat = this.chatId()
    if (!chat) return
    const logins = [...new Set(sockets.flatMap((one) => (closed.has(one) ? [] : (attachedTo(one)?.login ?? []))))]
    if (!logins.length) return
    const at = Date.now()
    const asked = await Promise.all(
      logins.map(async (login) => [login, await reachByToken(this.env, login, at, chat)] as const),
    ).catch(() => null)
    if (!asked) return
    const reached = new Map(asked)
    let chatLives: boolean | null = null
    for (const socket of sockets) {
      const them = attachedTo(socket)
      if (!them?.login || closed.has(socket)) continue
      const answer = reached.get(them.login)
      if (!answer?.live) continue
      if (answer.reached) {
        if (answer.reached.role === 'read') amend(socket, { role: 'read' })
        continue
      }
      chatLives ??= await this.lives(chat).catch(() => false)
      if (!chatLives) continue
      socket.close(1008, 'no longer in this space')
      closed.add(socket)
    }
  }
  private async lives(chat: string): Promise<boolean> {
    const row = await this.env.DB.prepare(
      `select 1 as yes from chats ch join spaces sp on sp.id = ch.space_id
        where ch.id = ? and ch.ended_at is null and sp.deleted = 0`,
    )
      .bind(chat)
      .first<{ yes: number }>()
    return row !== null
  }
  private closedWho(closed: Set<WebSocket>, who: Who): boolean {
    return this.ctx.getWebSockets(who).every((one) => closed.has(one))
  }
  private async revoke(id: string, role: string | null): Promise<Response> {
    const chat = this.chatId()
    const theirs = this.ctx.getWebSockets().filter((one) => attachedTo(one)?.id === id)
    const at = Date.now()
    const asked = chat
      ? await Promise.all(
          theirs.map(async (one) => {
            const login = attachedTo(one)?.login
            return login ? await reachByToken(this.env, login, at, chat) : null
          }),
        ).catch(() => null)
      : null
    let kept = false
    for (const [index, socket] of theirs.entries()) {
      const them = attachedTo(socket)
      if (!them) continue
      const answer = asked?.[index]
      const may = standing(answer, role)
      if (may === 'ended') {
        socket.close(SIGNED_OUT, 'signed out')
        continue
      }
      if (may === 'none') {
        socket.close(1008, 'no longer in this space')
        continue
      }
      if (may === 'read' || may === 'write') amend(socket, { role: may })
      kept = true
    }
    if (!kept) {
      await this.forgetSocketRow(id)
      this.sayHere()
    }
    return new Response(null, { status: 204 })
  }
  private async erase(): Promise<void> {
    await Promise.allSettled(this.under)
    await this.inTurn(() =>
      this.followsInTurn(async () => {
        for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'this chat is gone')
        await this.ctx.storage.deleteAlarm()
        await this.ctx.storage.deleteAll()
      }),
    )
  }
  private async writeSocketRow(who: string): Promise<void> {
    const chat = this.chatId()
    const space = readMeta(this.sql, 'space')
    if (!chat || !space) return
    await this.env.DB.prepare(
      `insert into chat_sockets (chat_id, space_id, who, opened_at) values (?, ?, ?, ?)
       on conflict(chat_id, who) do update
         set space_id = excluded.space_id, opened_at = excluded.opened_at`,
    )
      .bind(chat, space, who, Date.now())
      .run()
  }
  private async sweep(): Promise<void> {
    const chat = this.chatId()
    await sweepOpened(this.env, { name: 'chat_sockets', key: 'chat_id' }, async (other, them) =>
      other === chat
        ? this.hasSocketOf(them)
        : await openIn(await askChat(this.env, other, 'open', { [OPEN_HEADER]: them })),
    )
  }
  private hasSocketOf(id: string): boolean {
    return !!id && this.ctx.getWebSockets().some((socket) => attachedTo(socket)?.id === id)
  }
  private async forgetSocketRow(who: string): Promise<void> {
    const chat = this.chatId()
    if (!chat) return
    await this.env.DB.prepare('delete from chat_sockets where chat_id = ? and who = ?').bind(chat, who).run()
  }
}
function personOf(headers: Headers): Person | null {
  const id = headers.get('x-orden-who') ?? ''
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return null
  const guest = headers.get('x-orden-guest') === 'yes'
  const role = headers.get('x-orden-role')
  const device = headers.get('x-orden-device')
  return {
    id,
    guest,
    who: guest ? `guest:${id}` : `user:${id}`,
    role: role === 'owner' || role === 'write' ? role : 'read',
    ...(device ? { device } : {}),
  }
}
function resultOf(answer: Answer) {
  return answer.t === 'placed'
    ? { id: answer.id, seq: answer.seq, at: answer.at }
    : { id: answer.id ?? '', refused: answer.error }
}
function standing(answer: Awaited<ReturnType<typeof reachByToken>> | null | undefined, role: string | null): string {
  if (!answer) return role ?? 'none'
  if (!answer.live) return 'ended'
  return answer.reached?.role ?? 'none'
}
