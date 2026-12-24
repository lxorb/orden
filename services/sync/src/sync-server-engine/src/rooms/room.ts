import { Awareness } from 'y-protocols/awareness'
import {
  awarenessState,
  awarenessUpdate,
  forget,
  isCatchUp,
  isEdit,
  onlyAsks,
  readingFrame,
  unattended,
  receive,
  syncStep1,
  syncUpdate,
} from '@orden/rooms'
import { fold } from '@orden/rooms/fold'
import {
  ackFrame,
  BEAT,
  BEAT_ANSWER,
  epochFrame,
  frame,
  MOST_UPDATE_BYTES,
  NEW_EPOCH,
  NOW_READS,
  type PushAnswer,
  unframe,
} from '@orden/sync-core'
import * as Y from 'yjs'
import {
  amended,
  ASK_SIGNINS_EVERY,
  byteLength,
  type Env,
  assetsNamedIn,
  closedBack,
  fits,
  inTime,
  isObject,
  ITEM_HEADER,
  LATE,
  PUSHER_HEADER,
  type Note,
  note as noted,
  objectIn,
  onAlarm,
  OPEN_HEADER,
  openAnswer,
  openIn,
  picturesOf,
  pokeSpace,
  sha256,
  SIGNED_OUT,
  steadyEnv,
  stillSignedIn,
  sweepOpened,
  WRITTEN_HEADER,
} from '../../../sync-server/src/api'
import { MAX_NOTE_BYTES, noteBeside, noteById, saveNote, toldAgain, UNREADABLE } from '../notes'
import { revive } from '../sync2/ops'
import { EMPTY_HASH, KEPT } from '../sync2/tree'
import { noteText } from '../text'
import { historyOf, holds, ingested, says, seedOf, snapshotKey } from './epoch'
import {
  fileOf,
  fill,
  kindOf,
  leavesAPlane,
  neverHeld,
  noteKind,
  readsAs,
  takeInto,
  type Lines,
  linesOf,
  asWritten,
  unixLines,
  unixWords,
  writesOf,
  type RoomKind,
} from './kind'
import { RoomState, TOO_LARGE_IN_A_ROOM } from './state'
import { accessOf } from './access'
import { tellRoom } from '.'

const SETTLE_DELAY = 1_200
const SETTLES_WITHIN = 15_000
const MOST_ANNOUNCED = 32
const PRESENCE_LASTS = 45_000
export interface Held {
  noteId: string
  spaceId: string
  kind: RoomKind
  version?: number
  hash?: string
  saves?: true
  epoch?: number
  epochBase?: string
  snapshot?: number
  lines?: Lines
}
interface Attached {
  clients: number[]
  mayWrite: boolean
  who: string
  v2: boolean
  device: string
  login: string
  item: boolean
}
export interface Joining {
  writes: boolean
  who: string
  v2?: boolean
  device?: string
  login?: string
  epoch?: number | undefined
  item?: boolean
}
const TOO_LARGE = 1009
const NOT_IN_SPACE = [1008, 'no longer in this space'] as const
function heldIn(value: unknown): Held | null {
  if (typeof value !== 'object' || value === null) return null
  const held = value as Partial<Held>
  if (typeof held.noteId !== 'string' || typeof held.spaceId !== 'string') return null
  return {
    noteId: held.noteId,
    spaceId: held.spaceId,
    kind: kindOf(held.kind),
    ...(typeof held.version === 'number' ? { version: held.version } : {}),
    ...(typeof held.hash === 'string' && held.hash ? { hash: held.hash } : {}),
    ...(held.saves === true ? { saves: true } : {}),
    ...(typeof held.epoch === 'number' ? { epoch: held.epoch } : {}),
    ...(typeof held.epochBase === 'string' ? { epochBase: held.epochBase } : {}),
    ...(typeof held.snapshot === 'number' ? { snapshot: held.snapshot } : {}),
    ...(held.lines === 'crlf' || held.lines === 'lf' ? { lines: held.lines } : {}),
  }
}
const textIn = (value: unknown): string => (typeof value === 'string' ? value : '')
function attachedTo(socket: WebSocket): Attached {
  const attached: unknown = socket.deserializeAttachment()
  const held = isObject(attached) ? attached : {}
  return {
    clients: Array.isArray(held.clients) ? held.clients.filter((one) => typeof one === 'number') : [],
    mayWrite: held.mayWrite === true,
    who: textIn(held.who),
    v2: held.v2 === true,
    device: textIn(held.device),
    login: textIn(held.login),
    item: held.item === true,
  }
}
const attach = (socket: WebSocket, change: Partial<Attached>) => amended(socket, attachedTo, change)
const announcedBy = (socket: WebSocket): number[] => attachedTo(socket).clients
const mayWrite = (socket: WebSocket): boolean => attachedTo(socket).mayWrite
const whoOf = (socket: WebSocket): string => attachedTo(socket).who
const speaksV2 = (socket: WebSocket): boolean => attachedTo(socket).v2
const loginOf = (socket: WebSocket): string => attachedTo(socket).login
const PUSHED = 'push'
const PLANTED = 'planted'
const WRITERS = 'writers'
const SCAN_GAP = 500
const ITEM_BATCH = 'item-batch'
function picturesIn(text: string): Set<string> {
  return new Set([...picturesOf(text, true), ...picturesOf(text), ...assetsNamedIn(text)])
}
const REMEMBERED_PUSHES = 64
interface Remembered {
  push: string
  seq: number
  sv: Uint8Array
}
const isRemembered = (one: unknown): one is Remembered =>
  isObject(one) && typeof one.push === 'string' && typeof one.seq === 'number' && one.sv instanceof Uint8Array
interface Pushed {
  push: string
  epoch: number
  seq: number
  base: Uint8Array
  update: Uint8Array
  device?: string
}
function pushedIn(value: unknown): Pushed | null {
  if (!isObject(value)) return null
  const { push, epoch, seq, base, update, device } = value
  if (typeof push !== 'string' || typeof epoch !== 'number' || typeof seq !== 'number') return null
  if (!(base instanceof Uint8Array) || !(update instanceof Uint8Array)) return null
  return { push, epoch, seq, base, update, ...(typeof device === 'string' ? { device } : {}) }
}
type Unnamed<T> = T extends unknown ? Omit<T, 'id'> : never
type RoomAnswer = Unnamed<PushAnswer>
export type Ingested = { note: Note } | { conflict: true } | { refused: string }
interface Ingesting {
  text: string
  base?: number
  device?: string
}
function ingestIn(body: Uint8Array): Ingesting | null {
  const { text, base, device } = objectIn(new TextDecoder().decode(body)) ?? {}
  if (typeof text !== 'string') return null
  return {
    text,
    ...(typeof base === 'number' ? { base } : {}),
    ...(typeof device === 'string' ? { device } : {}),
  }
}
const REBUILT = 1012
function epochIn(header: string | null): number | undefined {
  const said = Number(header ?? '')
  return header !== null && Number.isSafeInteger(said) && said >= 0 ? said : undefined
}
function octets(body: Uint8Array): Response {
  return new Response(body, { headers: { 'content-type': 'application/octet-stream' } })
}
export class NoteRoom implements DurableObject {
  private state: RoomState
  private awareness: Awareness
  private opened: Promise<void> | null = null
  private held: Held | null = null
  private signInsAskedAt = 0
  private settleAt: number | null = null
  private settling = ''
  private settlingDevice: string | undefined = undefined
  private shown: Set<string> | null = null
  private batch: 'item' | 'whole' | null = null
  private scannedAt = 0
  private batchMarked = false
  private planted: Set<string> | null = null
  private writers = new Set<string>()
  private pushingItem = false
  private readonly env: Env
  constructor(
    private readonly ctx: DurableObjectState,
    env: Env,
  ) {
    this.env = steadyEnv(env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT_ANSWER))
    this.state = new RoomState(ctx.storage)
    this.awareness = new Awareness(this.state.doc)
    this.listen()
  }
  private listen() {
    unattended(this.awareness)
    const awareness = this.awareness
    this.state.doc.on('beforeTransaction', (transaction: Y.Transaction) => {
      this.turning(transaction.origin)
    })
    this.state.doc.on('update', (update: Uint8Array, origin: unknown) => {
      this.heard(origin)
      this.ctx.waitUntil(this.spread(update, origin))
    })
    awareness.on('update', (changed: AwarenessChange, origin: unknown) => {
      const clients = [...changed.added, ...changed.updated, ...changed.removed]
      if (!clients.length) return
      this.announced(origin, changed)
      this.send(awarenessUpdate(awareness, clients), origin)
    })
  }
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('x-orden-erase')) return await this.erase()
    const openOf = request.headers.get(OPEN_HEADER)
    if (openOf) return openAnswer(this.hasSocketOf(openOf))
    const revoked = request.headers.get('x-orden-revoked')
    if (revoked) return await this.revoke(revoked, request.headers.get('x-orden-role') ?? 'none')
    await this.askSignIns()
    if (request.headers.get(WRITTEN_HEADER)) {
      await this.writtenPast()
      return new Response(null, { status: 204 })
    }
    const noteId = request.headers.get('x-orden-note')
    const spaceId = request.headers.get('x-orden-space')
    if (!noteId || !spaceId) return new Response('no note', { status: 400 })
    const kind = kindOf(request.headers.get('x-orden-kind'))
    const held: Held = { noteId, spaceId, kind }
    const asked = request.headers.get('x-orden-doc')
    if (asked === 'push' || asked === 'pull' || asked === 'ingest') {
      const body = new Uint8Array(await request.arrayBuffer())
      await this.arrive(held)
      await this.caughtUpWithEpoch(epochIn(request.headers.get('x-orden-epoch')))
      if (asked === 'pull') return octets(await this.pull(body))
      await this.loadPlanted()
      this.pushingItem = request.headers.get(ITEM_HEADER) === 'yes'
      const pusher = request.headers.get(PUSHER_HEADER) ?? ''
      this.wroteBy(pusher)
      try {
        if (asked === 'push') return octets(await this.push(body, pusher))
        return Response.json(await this.ingest(body, pusher))
      } finally {
        this.pushingItem = false
      }
    }
    const pair = new WebSocketPair()
    await this.enter(pair[1], held, {
      writes: writesOf(request.headers.get('x-orden-write')),
      who: request.headers.get('x-orden-who') ?? '',
      v2: request.headers.get('x-orden-v2') === 'yes',
      device: request.headers.get('x-orden-device-id') ?? '',
      login: request.headers.get('x-orden-login') ?? '',
      epoch: epochIn(request.headers.get('x-orden-epoch')),
      item: request.headers.get(ITEM_HEADER) === 'yes',
    })
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
  async enter(server: WebSocket, held: Held, joining: Joining = { writes: true, who: '' }): Promise<void> {
    await this.arrive(held)
    await this.caughtUpWithEpoch(joining.epoch)
    await this.remember(held, joining.who)
    this.ctx.acceptWebSocket(server)
    const { writes, who, v2 = false, device = '', login = '', item = false } = joining
    attach(server, { mayWrite: writes, who, v2, device, login, item })
    const { epoch = 0, epochBase = '' } = this.held ?? {}
    if (v2 && epoch) server.send(epochFrame(epoch, epochBase))
    if (!(await this.settleInTime(server, held, joining))) return
    if (who) {
      this.ctx.waitUntil(
        this.sweep(held).catch((error: unknown) => {
          noted(`room ${held.noteId} sweep`, error, null)
        }),
      )
    }
    if (!writes) server.send(readingFrame())
    server.send(syncStep1(this.state.doc))
    if (v2 && device) {
      for (const one of this.ctx.getWebSockets()) {
        const other = attachedTo(one)
        if (one !== server && other.v2 && other.device === device) forget(this.awareness, other.clients, one)
      }
    }
    this.outlasted()
    const present = awarenessState(this.awareness)
    if (present) server.send(present)
  }
  private async settleInTime(server: WebSocket, held: Held, joining: Joining): Promise<boolean> {
    const settled = await inTime(this.settleIn(server, held, joining), SETTLES_WITHIN)
    if (settled !== LATE) return settled
    noted(`room ${held.noteId} join`, new Error('the database did not answer a join'), null)
    server.close(1011, 'try again')
    return false
  }
  private async settleIn(server: WebSocket, held: Held, joining: Joining): Promise<boolean> {
    try {
      await this.remember(held, joining.who)
    } catch (error) {
      server.close(1011, 'try again')
      throw error
    }
    return await this.stillLetIn(server, joining)
  }
  private async stillLetIn(server: WebSocket, joining: Joining): Promise<boolean> {
    const login = joining.login
    const noteId = this.held?.noteId
    if (!login || !noteId) return true
    const may = await accessOf(this.env, noteId, [login])
      .then((found) => found.get(login))
      .catch(() => undefined)
    if (may === 'read' && mayWrite(server)) {
      this.demote(server)
      return false
    }
    if (may !== 'none') return true
    this.shut(server, ...NOT_IN_SPACE)
    await this.forgetSocket(server)
    return false
  }
  private shut(socket: WebSocket, code: number, reason: string) {
    forget(this.awareness, announcedBy(socket), socket)
    socket.close(code, reason)
  }
  private demote(socket: WebSocket) {
    attach(socket, { mayWrite: false })
    this.shut(socket, NOW_READS, 'may do something else here now')
  }
  private async arrive(held: Held): Promise<void> {
    const here = this.held ?? heldIn(await this.ctx.storage.get('note'))
    if (here?.kind !== held.kind) {
      const row = await noteById(this.env, held.noteId)
      if (row?.epoch) held.kind = noteKind(row)
      if (here && here.kind !== held.kind) await this.crossed(here, held.kind)
    }
    await this.open(held)
  }
  private async crossed(held: Held, wanted: RoomKind): Promise<void> {
    await this.open(held)
    if ((await this.carried(held)) !== null && !(await this.settle(true))) {
      throw new Error(`this room still holds the ${held.kind} its file was`)
    }
    await this.forgetEveryone(held)
    for (const socket of this.ctx.getWebSockets()) this.shut(socket, REBUILT, 'this file is another kind of room now')
    await this.ctx.storage.deleteAll()
    this.held = null
    this.opened = null
    this.ctx.abort('the file behind this room is another kind of file now')
    throw new Error(`this room is starting again as a ${wanted} room`)
  }
  private async remember(held: Held, who: string): Promise<void> {
    if (!who) return
    await this.env.DB.prepare(
      `insert into room_sockets (note_id, space_id, who, opened_at) values (?, ?, ?, ?)
       on conflict(note_id, who) do update set opened_at = excluded.opened_at`,
    )
      .bind(held.noteId, held.spaceId, who, Date.now())
      .run()
  }
  private async sweep(held: Held): Promise<void> {
    await sweepOpened(this.env, { name: 'room_sockets', key: 'note_id' }, async (noteId, them) =>
      noteId === held.noteId
        ? this.hasSocketOf(them)
        : await openIn(await tellRoom(this.env, noteId, { [OPEN_HEADER]: them })),
    )
  }
  private hasSocketOf(who: string): boolean {
    return this.ctx.getWebSockets().some((socket) => whoOf(socket) === who)
  }
  private async forgetSocket(socket: WebSocket): Promise<void> {
    const who = whoOf(socket)
    const others = this.ctx.getWebSockets().some((one) => one !== socket && whoOf(one) === who)
    if (!others) await this.forgetPerson(who)
  }
  private async forgetPerson(who: string): Promise<void> {
    if (!who || !this.held) return
    await this.env.DB.prepare('delete from room_sockets where note_id = ? and who = ?')
      .bind(this.held.noteId, who)
      .run()
  }
  private async forgetEveryone(held: Held): Promise<void> {
    await this.env.DB.prepare('delete from room_sockets where note_id = ?').bind(held.noteId).run()
  }
  private async askSignIns(): Promise<Set<WebSocket>> {
    const closed = new Set<WebSocket>()
    const now = Date.now()
    if (now - this.signInsAskedAt < ASK_SIGNINS_EVERY) return closed
    this.signInsAskedAt = now
    const sockets = this.ctx.getWebSockets()
    const logins = sockets.map(loginOf).filter(Boolean)
    if (!logins.length) return closed
    const live = await stillSignedIn(this.env, logins).catch(() => null)
    if (!live) return closed
    for (const socket of sockets) {
      const login = loginOf(socket)
      if (!login || live.has(login)) continue
      this.shut(socket, SIGNED_OUT, 'signed out')
      closed.add(socket)
    }
    const noteOf = (this.held ?? heldIn(await this.ctx.storage.get('note')))?.noteId
    const access = noteOf ? await accessOf(this.env, noteOf, [...live]).catch(() => null) : null
    for (const socket of sockets) {
      const may = closed.has(socket) ? undefined : access?.get(loginOf(socket))
      if (may === 'none') this.shut(socket, ...NOT_IN_SPACE)
      else if (may === 'read' && mayWrite(socket)) this.demote(socket)
      else continue
      closed.add(socket)
    }
    const gone = new Set([...closed].map(whoOf))
    for (const socket of sockets) if (!closed.has(socket)) gone.delete(whoOf(socket))
    for (const who of gone) await this.forgetPerson(who)
    return closed
  }
  private async revoke(who: string, role: string): Promise<Response> {
    const sockets = this.ctx.getWebSockets()
    if (!sockets.length) return new Response(null, { status: 204 })
    await this.woken()
    const theirs = sockets.filter((socket) => whoOf(socket) === who)
    const noteId = this.held?.noteId
    const logins = theirs.map(loginOf).filter(Boolean)
    const access = noteId ? await accessOf(this.env, noteId, logins).catch(() => null) : null
    let kept = false
    for (const socket of theirs) {
      const login = loginOf(socket)
      const may = access && login ? (access.get(login) ?? 'ended') : role
      if (may === 'write' || may === 'read') {
        if ((may === 'write') !== mayWrite(socket)) this.demote(socket)
        kept = true
      } else if (may === 'ended') this.shut(socket, SIGNED_OUT, 'signed out')
      else this.shut(socket, ...NOT_IN_SPACE)
    }
    if (!kept) await this.forgetPerson(who)
    return new Response(null, { status: 204 })
  }
  private async erase(): Promise<Response> {
    for (const socket of this.ctx.getWebSockets()) this.shut(socket, ...NOT_IN_SPACE)
    this.held = null
    this.opened = null
    this.settleAt = null
    this.startEmpty()
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    return new Response(null, { status: 204 })
  }
  private startEmpty() {
    this.state.doc.destroy()
    this.awareness.destroy()
    this.state = new RoomState(this.ctx.storage)
    this.awareness = new Awareness(this.state.doc)
    this.listen()
  }
  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string) {
    if (typeof message === 'string') return
    const said = new Uint8Array(message)
    if (!mayWrite(socket) && !onlyAsks(said)) return
    await this.woken()
    if ((await this.askSignIns()).has(socket)) return
    if (!mayWrite(socket) && !onlyAsks(said)) return
    if (isEdit(said) && this.state.full()) {
      noted(`room ${this.held?.noteId ?? 'unknown'}`, new Error(TOO_LARGE_IN_A_ROOM), null)
      this.shut(socket, TOO_LARGE, TOO_LARGE_IN_A_ROOM)
      return
    }
    this.outlasted()
    const answer = receive(said, this.state.doc, this.awareness, socket, {
      mayAnnounce: (client) =>
        this.ctx.getWebSockets().every((one) => one === socket || !announcedBy(one).includes(client)),
    })
    if (answer) socket.send(answer)
    if (isCatchUp(said) && speaksV2(socket) && this.held?.snapshot === this.state.seq) {
      socket.send(this.acking())
    }
  }
  async webSocketClose(socket: WebSocket) {
    await closedBack(socket, async () => {
      forget(this.awareness, announcedBy(socket), socket)
      await this.woken()
      await this.forgetSocket(socket)
      if (this.ctx.getWebSockets().length <= 1) {
        if (this.held) await this.unixed(this.held, socket)
        await this.settle()
      }
    })
  }
  async webSocketError(socket: WebSocket) {
    forget(this.awareness, announcedBy(socket), socket)
    await this.woken()
    await this.forgetSocket(socket)
  }
  async alarm() {
    await onAlarm(this.ctx, 'room alarm', async () => {
      this.settleAt = null
      await this.woken()
      await this.settle()
    })
  }
  private async woken(): Promise<void> {
    if (this.opened) return this.opened
    const held = heldIn(await this.ctx.storage.get('note'))
    if (held) await this.open(held)
  }
  private open(held: Held): Promise<void> {
    if (this.opened) return this.opened
    this.held = held
    this.opened = this.alone(() =>
      this.load(held).catch((error: unknown) => {
        this.opened = null
        this.held = null
        this.startEmpty()
        throw error
      }),
    )
    return this.opened
  }
  private async load(held: Held): Promise<void> {
    const before = heldIn(await this.ctx.storage.get('note'))
    if (before?.noteId === held.noteId) Object.assign(held, { ...before, ...held })
    await this.ctx.storage.put('note', held)
    const loaded = await this.state.load()
    const row = await noteById(this.env, held.noteId)
    if (row?.epoch) {
      if (!loaded) await this.startEpoch(held, row, null)
      else if (held.epoch !== row.epoch) await this.startEpoch(held, row, await this.carried(held))
      else if (held.saves) Object.assign(held, { version: row.version, hash: row.hash })
      else await this.takeMissed(held, row)
    } else if (!loaded) {
      const file = await this.fileText(held, row)
      await this.state.seed((doc) => fill(held.kind, doc, file))
      if (held.kind === 'words') held.lines = linesOf(file)
      if (row) {
        held.version = row.version
        held.hash = await sha256(this.written(held))
      }
      await this.ctx.storage.put('note', held)
    } else {
      await this.unixed(held)
      await this.caughtUp(held)
    }
    await this.loadPlanted()
    const unscanned = (await this.ctx.storage.get<boolean>(ITEM_BATCH)) === true
    this.shown = unscanned ? new Set() : picturesIn(this.written(held))
    this.batch = unscanned ? 'item' : null
    const waiting = this.ctx.getWebSockets()
    if (waiting.length) this.send(syncStep1(this.state.doc), null)
  }
  private async takeMissed(held: Held, row: Note): Promise<void> {
    if ((held.epoch ?? 0) <= 1 || held.epochBase !== EMPTY_HASH || held.hash !== EMPTY_HASH) return
    if (row.hash === EMPTY_HASH || row.deleted || held.kind !== 'words') return
    const file = await this.fileText(held, row)
    if ((await sha256(file)) !== row.hash) return
    const text = unixLines(file)
    const typed = fileOf(held.kind, this.state.doc)
    if (!inside(text, typed)) {
      const whole = typed && !text.endsWith('\n') ? `${text}\n${typed}` : text + typed
      const update = ingested(held.kind, this.state.doc, held.noteId, typed, whole)
      if (update) Y.applyUpdateV2(this.state.doc, update, PUSHED)
    }
    held.lines = linesOf(file)
    await this.keepDocument(held)
    const { seq, changes } = await toldAgain(this.env, row)
    if (!changes) return
    held.version = row.version + 1
    held.hash = row.hash
    await this.ctx.storage.put('note', held)
    await pokeSpace(this.env, this.ctx, held.spaceId, seq)
  }
  private async alone(work: () => Promise<void>): Promise<void> {
    const ended = await this.ctx.blockConcurrencyWhile(() => Promise.allSettled([work()]))
    if (ended[0].status === 'rejected') throw ended[0].reason
  }
  private async writtenPast(): Promise<void> {
    await this.woken()
    const held = this.held
    if (!held || (held.epoch ?? 0) >= 1) return
    await this.alone(() => this.caughtUp(held))
  }
  private async caughtUp(held: Held): Promise<void> {
    if (held.version === undefined || held.hash === undefined) return
    const row = await noteById(this.env, held.noteId)
    if (!row || row.deleted || row.version === held.version) return
    if (noteKind(row) !== held.kind) return
    const mine = this.written(held)
    if ((await sha256(mine)) !== held.hash) return
    const file = await this.fileText(held, row)
    if (!file) return
    if (!readsAs(held.kind, file)) return
    if (file !== mine) {
      if (held.lines === undefined) takeInto(held.kind, this.state.doc, mine, file)
      else {
        takeInto(held.kind, this.state.doc, fileOf(held.kind, this.state.doc), unixLines(file))
        held.lines = linesOf(file)
      }
    }
    held.version = row.version
    held.hash = await sha256(this.written(held))
    await this.ctx.storage.put('note', held)
  }
  private written(held: Held): string {
    const words = fileOf(held.kind, this.state.doc)
    return held.kind === 'words' ? asWritten(held.lines, words) : words
  }
  private async unixed(held: Held, leaving?: WebSocket): Promise<void> {
    if (held.kind !== 'words' || held.lines !== undefined || (held.epoch ?? 0) >= 1) return
    if (this.ctx.getWebSockets().some((socket) => socket !== leaving)) return
    const was = fileOf(held.kind, this.state.doc)
    held.lines = linesOf(was)
    unixWords(this.state.doc, PUSHED)
    if (held.hash !== undefined && held.hash === (await sha256(was))) {
      held.hash = await sha256(this.written(held))
    }
    await this.ctx.storage.put('note', held)
  }
  private async spread(update: Uint8Array, origin: unknown) {
    this.send(syncUpdate(update), origin)
    if (isSocket(origin)) {
      const { who, device, mayWrite: writes } = attachedTo(origin)
      this.settling = who
      this.settlingDevice = device === '' ? undefined : device
      if (writes) this.wroteBy(who)
    }
    await this.state.record(update).catch((wrong: unknown) => {
      noted(`room ${this.held?.noteId ?? 'unknown'}`, wrong, null)
    })
    await this.settleSoon()
  }
  private sourceOf(origin: unknown): 'item' | 'whole' {
    return (isSocket(origin) ? attachedTo(origin).item : origin === PUSHED && this.pushingItem) ? 'item' : 'whole'
  }
  private turning(origin: unknown) {
    if (!this.held || this.batch === null || this.batch === this.sourceOf(origin)) return
    if (Date.now() - this.scannedAt >= SCAN_GAP) this.scan()
    else this.batch = 'item'
  }
  private heard(origin: unknown) {
    if (!this.held) return
    this.batch ??= this.sourceOf(origin)
    if (this.batch === 'item') this.markBatch()
  }
  private markBatch() {
    if (this.batchMarked) return
    this.batchMarked = true
    this.ctx.waitUntil(this.ctx.storage.put(ITEM_BATCH, true))
  }
  private scan() {
    const held = this.held
    const batch = this.batch
    this.batch = null
    if (!held || batch === null) return
    const before = this.shown ?? new Set<string>()
    const now = picturesIn(this.written(held))
    this.shown = now
    this.scannedAt = Date.now()
    if (batch !== 'item') return
    this.planted ??= new Set()
    for (const one of now) if (!before.has(one)) this.planted.add(one)
    this.batchMarked = false
    this.ctx.waitUntil(this.ctx.storage.put(PLANTED, [...this.planted]))
    this.ctx.waitUntil(this.ctx.storage.delete(ITEM_BATCH).then(() => undefined))
  }
  private wroteBy(who: string) {
    if (!who || this.writers.has(who)) return
    this.writers.add(who)
    this.ctx.waitUntil(this.ctx.storage.put(WRITERS, [...this.writers]))
  }
  private async takeWriters(): Promise<string[]> {
    const kept = (await this.ctx.storage.get<string[]>(WRITERS)) ?? []
    return [...new Set([...kept, ...this.writers])]
  }
  private async writersHeard(heard: readonly string[]) {
    for (const one of heard) this.writers.delete(one)
    if (this.writers.size) await this.ctx.storage.put(WRITERS, [...this.writers])
    else await this.ctx.storage.delete(WRITERS)
  }
  private async loadPlanted() {
    const kept = await this.ctx.storage.get<string[]>(PLANTED)
    this.planted = new Set([...(kept ?? []), ...(this.planted ?? [])])
  }
  private async unplant(taken: readonly string[]) {
    if (!taken.length) return
    const gone = new Set(taken)
    const kept = await this.ctx.storage.get<string[]>(PLANTED)
    this.planted = new Set([...(this.planted ?? [])].filter((one) => !gone.has(one)))
    const left = (kept ?? []).filter((one) => !gone.has(one))
    if (left.length) await this.ctx.storage.put(PLANTED, left)
    else await this.ctx.storage.delete(PLANTED)
  }
  private async settleSoon() {
    if (this.settleAt !== null && this.settleAt > Date.now()) return
    if (this.settleAt === null && (await this.ctx.storage.getAlarm()) !== null) return
    this.settleAt = Date.now() + SETTLE_DELAY
    await this.ctx.storage.setAlarm(this.settleAt)
  }
  private send(message: Uint8Array, except: unknown, hears: (socket: WebSocket) => boolean = () => true) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except || !hears(socket)) continue
      try {
        socket.send(message)
      } catch {
        // A socket the runtime has already given up on. Its close handler takes
        // the carets away; there is nothing to do about it here.
      }
    }
  }
  private outlasted() {
    const now = Date.now()
    const stale = [...this.awareness.meta]
      .filter(([client, meta]) => this.awareness.states.has(client) && now - meta.lastUpdated > PRESENCE_LASTS)
      .map(([client]) => client)
    if (stale.length) forget(this.awareness, stale, null)
  }
  private announced(origin: unknown, changed: AwarenessChange) {
    if (!isSocket(origin)) return
    if (!changed.added.length && !changed.removed.length) return
    const gone = new Set(changed.removed)
    const clients = [...new Set([...announcedBy(origin), ...changed.added])]
      .filter((one) => !gone.has(one))
      .slice(-MOST_ANNOUNCED)
    attach(origin, { clients })
  }
  private async settle(crossing = false): Promise<boolean> {
    const held = this.held
    if (!held) return false
    await this.state.flush()
    const document = (held.epoch ?? 0) >= 1
    const kept = () =>
      this.env.DB.prepare(`select * from notes where id = ? and ${KEPT}`).bind(held.noteId).first<Note>()
    let file = document ? await noteById(this.env, held.noteId) : await kept()
    if (!file) return false
    if ((file.epoch ?? 0) > (held.epoch ?? 0)) {
      await this.startEpoch(held, file, await this.carried(held))
      await this.settleSoon()
      return false
    }
    if (!crossing && noteKind(file) !== held.kind) {
      noted(
        `room ${held.noteId}`,
        new Error(`the file is a ${noteKind(file)} room now and this one holds ${held.kind}`),
        null,
      )
      return false
    }
    await this.loadPlanted()
    this.scan()
    const settled = this.written(held)
    const planted = [...(this.planted ?? [])]
    const writers = await this.takeWriters()
    const size = byteLength(settled)
    if (size > MAX_NOTE_BYTES) return false
    if (leavesAPlane(held.kind, this.state.doc)) {
      noted(`room ${held.noteId}`, new Error('this room holds a plane and is read as words'), null)
      return false
    }
    if (!settled && file.size > 0 && neverHeld(this.state.doc)) {
      noted(`room ${held.noteId}`, new Error('this room never held the file it would empty'), null)
      return false
    }
    if (crossing || (await sha256(settled)) !== held.hash) {
      const back = document && !!file.deleted
      if (back) {
        const by = this.settling || null
        await revive(this.env, held.spaceId, this.settlingDevice, held.noteId, by, this.state.changedAt)
        file = await kept()
        if (!file) return false
      }
      if (size > file.size) {
        const owner = await this.env.DB.prepare('select user_id from spaces where id = ?')
          .bind(file.space_id)
          .first<{ user_id: string }>()
        if (owner && !(await fits(this.env, owner.user_id, size, file.size))) return false
      }
      if (!document && held.version !== undefined && file.version !== held.version) {
        await this.keptBeside(file, settled, held.kind)
      }
      if (document && !held.saves) {
        held.saves = true
        await this.ctx.storage.put('note', held)
      }
      const device = this.settlingDevice
      const saved = await saveNote(this.env, file, settled, this.settling, {
        ...(document ? { epoch: held.epoch ?? 0 } : {}),
        vouches: true,
        unvouched: planted,
        writers,
        ...(device === undefined ? {} : document ? { docBy: device } : { versionBy: device }),
      })
      if (!saved) {
        await this.settleSoon()
        return false
      }
      await this.unplant(planted)
      await this.writersHeard(writers)
      held.version = saved.version
      held.hash = saved.hash
      if (document && saved !== file) {
        await pokeSpace(this.env, this.ctx, held.spaceId, saved.seq, back ? undefined : this.settlingDevice)
      }
    } else if (!document) return file.hash === held.hash
    if (document) await this.keepDocument(held)
    else await this.ctx.storage.put('note', held)
    this.settling = ''
    return true
  }
  private async keepDocument(held: Held): Promise<void> {
    await this.state.flushAll()
    const { doc, seq, changedAt } = this.state
    const ack = this.acking()
    if (held.snapshot !== seq) {
      await this.env.NOTES.put(snapshotKey(held.noteId), Y.encodeStateAsUpdateV2(doc), {
        httpMetadata: { contentType: 'application/octet-stream' },
        customMetadata: {
          seq: String(seq),
          epoch: String(held.epoch ?? 0),
          epochBase: held.epochBase ?? '',
          at: String(changedAt),
        },
      })
      held.snapshot = seq
    }
    await this.ctx.storage.put('note', held)
    this.send(ack, null, speaksV2)
    this.settlingDevice = undefined
  }
  private acking(): Uint8Array {
    const { doc, seq } = this.state
    const sv = Y.encodeStateVector(doc)
    return ackFrame(seq, sv, Y.encodeStateAsUpdateV2(doc, sv))
  }
  private fileText(held: Held, row: Note | null): Promise<string> {
    return noteText(this.env, held.spaceId, { id: held.noteId, hash: row?.hash ?? '' })
  }
  private async caughtUpWithEpoch(said: number | undefined): Promise<void> {
    const held = this.held
    if (!held || said === undefined || said <= (held.epoch ?? 0)) return
    const row = await noteById(this.env, held.noteId)
    if (!row || (row.epoch ?? 0) <= (held.epoch ?? 0)) return
    await this.alone(async () => {
      await this.startEpoch(held, row, await this.carried(held))
    })
  }
  private async carried(held: Held): Promise<string | null> {
    if (neverHeld(this.state.doc)) return null
    if (held.hash !== undefined && (await sha256(this.written(held))) === held.hash) return null
    return fileOf(held.kind, this.state.doc)
  }
  private async startEpoch(held: Held, row: Note, carried: string | null): Promise<void> {
    const body = await this.fileText(held, row)
    const words = held.kind === 'words'
    const text = words ? unixLines(body) : body
    const bodyHash = await sha256(body)
    let epoch = row.epoch ?? 0
    let base = row.epoch_base ?? bodyHash
    let history = await historyOf(this.env, held.noteId, epoch)
    if (history ? bodyHash !== row.hash : !body && row.size > 0) {
      throw new Error('the text of this note could not be read')
    }
    const seedIn = (which: number) => seedOf(held.kind, held.noteId, which, body)
    if (history ? says(held.kind, history.update) !== says(held.kind, seedIn(epoch)) : base !== bodyHash) {
      history = null
      await this.env.DB.prepare('update notes set epoch = ?, epoch_base = ? where id = ? and epoch = ?')
        .bind(epoch + 1, bodyHash, held.noteId, epoch)
        .run()
      const again = await noteById(this.env, held.noteId)
      epoch = again?.epoch ?? epoch + 1
      base = again?.epoch_base ?? bodyHash
    }
    let target = text
    if (carried !== null) {
      if (held.hash === undefined || held.hash === bodyHash) target = carried
      else if (words && inside(text, carried)) target = carried
      else if (!words || !inside(carried, text)) await this.besideTheNote(held, carried)
    }
    await this.closeForEpoch(epoch, base)
    const wroteAt = this.state.changedAt
    await this.state.clear()
    this.startEmpty()
    if (history) this.state.goesOn(history)
    Y.applyUpdateV2(this.state.doc, history?.update ?? seedIn(epoch), PUSHED)
    if (history) this.state.changedAt = history.at
    const seeded = fileOf(held.kind, this.state.doc)
    held.epoch = epoch
    held.epochBase = base
    held.version = row.version
    if (words) held.lines = linesOf(body)
    else delete held.lines
    held.hash = await sha256(this.written(held))
    delete held.snapshot
    delete held.saves
    const update = ingested(held.kind, this.state.doc, held.noteId, seeded, target)
    if (update) Y.applyUpdateV2(this.state.doc, update, PUSHED)
    if (carried !== null) this.state.changedAt = wroteAt
    await this.state.compact()
    await this.ctx.storage.put('note', held)
  }
  private async besideTheNote(held: Held, words: string): Promise<void> {
    const file = await noteById(this.env, held.noteId)
    if (file) await noteBeside(this.env, file, words, this.settling)
  }
  private async closeForEpoch(epoch: number, base: string): Promise<void> {
    const sockets = this.ctx.getWebSockets()
    for (const socket of sockets) {
      forget(this.awareness, announcedBy(socket), socket)
      try {
        if (speaksV2(socket)) {
          socket.send(epochFrame(epoch, base))
          socket.close(NEW_EPOCH, 'this note starts a new document')
        } else {
          socket.close(REBUILT, 'this note starts a new document')
        }
      } catch {
        // A socket the runtime already gave up on is closed either way.
      }
    }
    if (sockets.length && this.held) await this.forgetEveryone(this.held)
  }
  private async push(body: Uint8Array, pusher: string): Promise<Uint8Array> {
    const pushed = pushedIn(unframe(body))
    const held = this.held
    if (!pushed || !held) return frame({ refused: 'gone' } satisfies RoomAnswer)
    if (pushed.epoch !== (held.epoch ?? 0)) {
      return frame({ epoch: held.epoch ?? 0 } satisfies RoomAnswer)
    }
    const remembered = ((await this.ctx.storage.get<unknown[]>('pushes')) ?? []).filter(isRemembered)
    const before = remembered.find((one) => one.push === pushed.push)
    if (before) return frame({ ok: true, seq: before.seq, sv: before.sv } satisfies RoomAnswer)
    if (pushed.update.length > MOST_UPDATE_BYTES || this.state.full()) {
      return frame({ refused: 'large' } satisfies RoomAnswer)
    }
    if (pushed.seq !== this.state.seq) {
      await this.state.flushAll()
      try {
        return frame({
          moved: Y.encodeStateAsUpdateV2(this.state.doc, pushed.base),
          seq: this.state.seq,
          sv: Y.encodeStateVector(this.state.doc),
          at: this.state.changedAt,
        } satisfies RoomAnswer)
      } catch {
        return frame({ refused: 'gone' } satisfies RoomAnswer)
      }
    }
    try {
      if (!holds(this.state.doc, pushed.base)) return frame({ refused: 'gone' } satisfies RoomAnswer)
      this.settling = pusher
      this.settlingDevice = pushed.device
      Y.applyUpdateV2(this.state.doc, pushed.update, PUSHED)
    } catch {
      return frame({ refused: 'gone' } satisfies RoomAnswer)
    }
    const seq = this.state.seq
    const sv = Y.encodeStateVector(this.state.doc)
    await this.state.flushAll()
    await this.ctx.storage.put('pushes', [...remembered, { push: pushed.push, seq, sv }].slice(-REMEMBERED_PUSHES))
    await this.settleSoon()
    return frame({ ok: true, seq, sv } satisfies RoomAnswer)
  }
  private async pull(body: Uint8Array): Promise<Uint8Array> {
    const asked: unknown = unframe(body)
    const sv = (asked as { sv?: unknown } | null)?.sv
    const held = this.held
    if (!(sv instanceof Uint8Array) || !held) return frame({ refused: 'gone' })
    await this.state.flushAll()
    try {
      return frame({
        update: Y.encodeStateAsUpdateV2(this.state.doc, sv),
        seq: this.state.seq,
        epoch: held.epoch ?? 0,
        epochBase: held.epochBase ?? '',
      })
    } catch {
      return frame({ refused: 'gone' })
    }
  }
  private async ingest(body: Uint8Array, pusher: string): Promise<Ingested> {
    const asked = ingestIn(body)
    const held = this.held
    if (!asked || !held || (held.epoch ?? 0) < 1) return { refused: 'gone' }
    const unsettled = (await sha256(this.written(held))) !== held.hash
    const settled = !unsettled || (await this.settle())
    const level = held.hash
    const row = await noteById(this.env, held.noteId)
    if (!row) return { refused: 'gone' }
    if (asked.base !== undefined && row.version !== asked.base) return { conflict: true }
    if (!readsAs(held.kind, asked.text)) return { refused: UNREADABLE }
    const words = held.kind === 'words'
    const text = words ? unixLines(asked.text) : asked.text
    const lines = words ? linesOf(asked.text) : undefined
    const current = fileOf(held.kind, this.state.doc)
    if (asked.base !== undefined && text !== current) {
      if (!settled) return { refused: 'unsaved' }
      if (
        (await sha256(this.written(held))) !== level ||
        held.hash !== level ||
        fileOf(held.kind, this.state.doc) !== current
      ) {
        return { conflict: true }
      }
    }
    const update = ingested(held.kind, this.state.doc, held.noteId, current, text)
    if (!update && (lines === undefined || lines === held.lines)) return { note: row }
    this.settling = pusher
    this.settlingDevice = asked.device
    if (lines !== undefined) held.lines = lines
    if (update) Y.applyUpdateV2(this.state.doc, update, PUSHED)
    await this.state.flushAll()
    if (!(await this.settle())) return { refused: 'unsaved' }
    const after = await noteById(this.env, held.noteId)
    return after ? { note: after } : { refused: 'gone' }
  }
  private async keptBeside(file: Note, settling: string, kind: RoomKind) {
    const wrote = await noteText(this.env, file.space_id, file)
    if (!wrote || wrote === settling) return
    if (kind === 'words' && inside(wrote, settling)) return
    await noteBeside(this.env, file, wrote)
  }
}
function inside(from: string, to: string): boolean {
  const change = fold(from, to)
  return !change || change.from === change.to
}
interface AwarenessChange {
  added: number[]
  updated: number[]
  removed: number[]
}
function isSocket(value: unknown): value is WebSocket {
  return typeof value === 'object' && value !== null && 'serializeAttachment' in value
}
