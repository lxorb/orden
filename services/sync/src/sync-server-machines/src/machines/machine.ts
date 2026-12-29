import { BEAT, BEAT_ANSWER } from '@orden/sync-core'
import {
  amended,
  askHub,
  closedBack,
  endRight,
  fromBase64,
  inTime,
  isObject,
  LATE,
  note,
  onAlarm,
  randomToken,
  SocketLock,
  stillSignedIn,
  steadyEnv,
  turns,
  type Env,
} from '../../../sync-server/src/api'
import { audit, type Detail, failureOf, type Step } from './audit'
import { whyNotWake } from './gate'
import { HostRefused } from './hetzner-host'
import { hostOf } from './host'
import { SECRET } from './link'
import {
  type Disk,
  diskFull,
  type MachineHost,
  type MachineState,
  mayType,
  sizeOf,
  type SpaceRole,
  type Typed,
  type Typing,
} from '@orden/online'
import {
  type ClientFrame,
  clientFrameOf,
  type DownReason,
  INPUT_RATE,
  isReport,
  type Key,
  KEYS_WAIT,
  linkFrame,
  type MachineFrame,
  MOST_INPUT,
  MOST_SOCKETS,
  ordendFrameOf,
  type OrdendFrame,
  outFrame,
  PING_EVERY,
  QUIET_FOR,
  type Refusal,
  REFUSALS,
  type ServerFrame,
  type SessionNow,
  text,
} from '@orden/online/wire'
import { type Reached, reachAgain } from './reach'
import { serviceOf } from './service'
function aside(at: string, work: Promise<unknown>): void {
  work.catch((error: unknown) => {
    note(at, error, null)
  })
}
const MINUTE = 60_000
const SAVE_WAIT = 15_000
const START_LIMIT = 90_000
const LINK_LIMIT = 20_000
const TYPING_FOR = 2_000
const SEEN_EVERY = MINUTE
const OPENS_A_MINUTE = 10
const CALLBACKS_A_MINUTE = 10
const LIST_WAIT = 3_000
const MOST_KEYS = 1024 * 1024
const PROVISION_EVERY = 10_000
const FIRST_LOOK = 1_000
const FIRST_BOOT_LIMIT = 20 * MINUTE
const REBOOT_AFTER = 3 * MINUTE
const REBOOT_LIMIT = 10 * MINUTE
const SILENT_AGAIN = 5 * MINUTE
const ME = 'me'
const PROVISION = 'provision'
const STATE = 'state'
const DOWN = 'down'
const RESTORED = 'restored'
const KEPT_ABOVE = 5
const REFUSED_SOCKET = 'refused'
const ENDING = 'ending'
export interface Viewer {
  who: string
  device: string
  term: string
  session: string
  guest: boolean
  role: SpaceRole | null
  owns: boolean
  typing: Typing
  cols: number
  rows: number
  seen: number
  login?: string
  name?: string
  hold?: boolean
  parked?: boolean
  met?: boolean
  lost?: boolean
}
type Keys = Extract<MachineFrame, { t: 'in' }>
interface Held {
  socket: WebSocket
  viewer: Viewer
}
const UNREACHED = 'no longer reaches this terminal'
const placeOf = ({ who, term }: { who: string; term: string }) => `${who}\n${term}`
interface Me {
  id: string
  user: string
}
interface Provision {
  since: number
  why: 'boot' | 'recover'
  rebooted: boolean
}
interface SessionNews {
  program?: Extract<ServerFrame, { t: 'program' }>
  ended?: Extract<ServerFrame, { t: 'ended' }>
  size?: Extract<ServerFrame, { t: 'size' }>
}
const OPEN = 1
const encoder = new TextEncoder()
async function capped<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  const answer = await inTime(promise, ms)
  if (answer === LATE) throw new Error(`${what} took longer than ${String(ms)} ms`)
  return answer
}
function viewerOf(socket: WebSocket): Viewer | null {
  const held: unknown = socket.deserializeAttachment()
  return isObject(held) && typeof held.who === 'string' && typeof held.session === 'string'
    ? (held as Partial<Viewer> as Viewer)
    : null
}
const amend = (socket: WebSocket, change: Partial<Viewer>) => amended(socket, viewerOf, change)
export class Machine implements DurableObject {
  private link: WebSocket | null = null
  private waking: Promise<void> | null = null
  private readonly next = new Map<WebSocket, number>()
  private readonly typed = new Map<string, Typed[]>()
  private readonly ends = new Map<string, number>()
  private readonly news = new Map<string, SessionNews>()
  private readonly rate = new Map<string, { second: number; count: number }>()
  private readonly lastKey = new Map<string, number>()
  private readonly lastDevice = new Map<string, string>()
  private opens = { minute: 0, count: 0 }
  private callbacks = { minute: 0, count: 0 }
  private homeBytes: number | null = null
  private saved: (() => void) | null = null
  private readonly inTurn = turns()
  private changing = false
  private heard = 0
  private recovering: { lost: WebSocket | null; done: Promise<void> } | null = null
  private disk: Disk | null = null
  private diskSaid = false
  private relinked = 0
  private readonly early = new Map<string, { at: number; keys: { who: string; frame: Keys }[] }>()
  private readonly rousing = new Set<WebSocket>()
  private shells = new Map<string, string | null>()
  private listing: ((sessions: SessionNow[] | null) => void)[] = []
  private readonly lock: SocketLock<Viewer>
  private readonly env: Env
  private readonly host: MachineHost
  constructor(
    private readonly ctx: DurableObjectState,
    env: Env,
    host?: MachineHost,
  ) {
    this.env = steadyEnv(env, ctx)
    this.host = host ?? hostOf(ctx, this.env)
    this.lock = new SocketLock<Viewer>({
      ctx,
      viewerOf,
      drives,
      say: (socket, frame) => {
        this.say(socket, frame)
      },
      parked: (socket) => this.next.set(socket, -1),
      handed: (session) => {
        this.people(session)
      },
    })
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT_ANSWER))
  }
  async fetch(request: Request): Promise<Response> {
    const headers = request.headers
    await this.remember(headers)
    switch (headers.get('x-orden-machine') ?? '') {
      case 'join':
        return this.join(headers)
      case 'start':
        await this.wake()
        return Response.json({ state: await this.state() })
      case 'stop':
        await this.sleep(downOf(headers.get('x-orden-reason')))
        return Response.json({ state: await this.state() })
      case 'state':
        return Response.json({ state: await this.state() })
      case 'typing':
        this.retype(headers.get('x-orden-term') ?? '', headers.get('x-orden-typing'))
        return new Response(null, { status: 204 })
      case 'signedout':
      case 'revoke':
        await this.recheck().catch(this.sentBack(() => this.ctx.getWebSockets()))
        return new Response(null, { status: 204 })
      case 'end':
        await this.endSession(headers.get('x-orden-session') ?? '')
        return new Response(null, { status: 204 })
      case 'erase':
        return await this.change(() => this.erase(headers.get('x-orden-id')))
      case 'restart':
        await this.restartOrdend(headers.get('x-orden-who'))
        return Response.json({ state: await this.state() })
      case 'reboot':
        await this.change(() => this.reboot())
        return Response.json({ state: await this.state() })
      case 'sessions':
        return Response.json({ sessions: await this.sessions() })
      default:
        return new Response('not something a machine does', { status: 400 })
    }
  }
  private async remember(headers: Headers): Promise<void> {
    const id = headers.get('x-orden-id')
    const user = headers.get('x-orden-user')
    if (!id || !user) return
    const known = await this.ctx.storage.get<Me>(ME)
    if (known?.id !== id || known.user !== user) await this.ctx.storage.put(ME, { id, user })
  }
  private join(headers: Headers): Response {
    const pair = new WebSocketPair()
    aside('machine enter', this.enter(pair[1], viewerFrom(headers), headers.get('x-orden-wake') ?? 'no'))
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
  async enter(server: WebSocket, viewer: Viewer, wake: string): Promise<void> {
    const invitedWriter = !viewer.guest && viewer.role === 'write'
    const room = viewer.owns ? MOST_SOCKETS : MOST_SOCKETS - KEPT_ABOVE * (invitedWriter ? 1 : 2)
    if (this.ctx.getWebSockets(viewer.session).length >= room) {
      this.ctx.acceptWebSocket(server, [REFUSED_SOCKET])
      this.say(server, { t: 'refused', error: 'rate' })
      server.close(4429, 'too many sockets on this terminal')
      return
    }
    this.ctx.acceptWebSocket(server, [viewer.session])
    server.serializeAttachment(viewer)
    this.next.set(server, -1)
    await this.recheck().catch(this.sentBack(() => [server]))
    if (server.readyState !== OPEN) return
    const state = await this.state()
    this.tellRole(server, viewer)
    const reason = await this.down()
    this.say(server, { t: 'machine', state, ...(reason ? { reason } : {}) })
    if (state === 'awake' && !this.link) this.say(server, { t: 'link', up: false })
    const news = this.news.get(viewer.session)
    if (news?.size) this.say(server, news.size)
    if (news?.program) this.say(server, news.program)
    if (news?.ended) this.say(server, news.ended)
    if (this.diskSaid) this.say(server, { t: 'note', note: 'disk' })
    this.people(viewer.session)
    const me = await this.me()
    if (me) {
      await audit(this.env, me.id, 'open', {
        who: viewer.who,
        device: viewer.device,
        detail: viewer.guest ? 'guest' : viewer.owns ? 'owner' : viewer.role,
      })
    }
    if (state === 'asleep' && viewer.owns) {
      if (wake === 'yes') await this.wake()
      else if (isRefusal(wake)) this.say(server, { t: 'refused', error: wake })
    }
  }
  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string): Promise<void> {
    this.lock.heard(socket)
    const viewer = viewerOf(socket)
    if (!viewer) return
    if (typeof message !== 'string') {
      if (!viewer.parked) this.input(socket, viewer, new Uint8Array(message), true)
      return
    }
    const frame = clientFrameOf(message)
    if (!frame) return
    if (viewer.parked && frame.t !== 'hello' && frame.t !== 'take' && frame.t !== 'leave') return
    switch (frame.t) {
      case 'hello': {
        const said = amend(socket, { cols: frame.cols, rows: frame.rows, ...(frame.hold ? { hold: true } : {}) })
        if (said && drives(said) && !(await this.lock.claim(socket, false))) break
        await this.hello(socket, frame.since, frame.shell)
        break
      }
      case 'take':
        if (!drives(viewer)) this.say(socket, { t: 'refused', error: 'role' })
        else if (await this.lock.claim(socket, true)) this.say(socket, { t: 'hold' })
        break
      case 'leave':
        await this.lock.leave(socket)
        break
      case 'in':
        this.input(
          socket,
          viewer,
          frame.raw ? Uint8Array.from(frame.data, (char) => char.charCodeAt(0) & 0xff) : encoder.encode(frame.data),
          isReport(frame.data),
          frame.key,
        )
        break
      case 'wake': {
        const ended = this.news.get(viewer.session)?.ended
        if (ended) {
          this.say(socket, ended)
          break
        }
        this.ensureOpen(viewer)
        this.rouse(socket, viewer)
        this.tellShell(socket, viewer.session)
        break
      }
      case 'size':
        this.resized(socket, frame.cols, frame.rows)
        break
      case 'start':
        if (!maySocketType(viewer)) this.say(socket, { t: 'refused', error: 'role' })
        else {
          this.again(viewer)
          this.ensureOpen(viewer)
          this.rouse(socket, viewer)
        }
        break
      case 'resume':
        await this.resume(socket)
        break
      case 'callback':
        this.callback(socket, viewer, frame.url)
        break
      case 'image':
        this.image(socket, viewer, frame)
        break
    }
  }
  async webSocketClose(socket: WebSocket): Promise<void> {
    await closedBack(socket, () => this.gone(socket))
  }
  async webSocketError(socket: WebSocket): Promise<void> {
    await this.gone(socket)
  }
  private readonly sentBack = (sockets: () => WebSocket[]) => (error: unknown) => {
    note('machine recheck', error, null)
    for (const socket of sockets()) this.end(socket, 1012, 'ask at the door again')
  }
  private end(socket: WebSocket, code: number, reason: string): void {
    const viewer = viewerOf(socket)
    if (!viewer) return
    endRight(socket, code, reason)
    aside('machine gone', this.gone(socket, viewer))
  }
  private async gone(socket: WebSocket, viewer = viewerOf(socket)): Promise<void> {
    this.next.delete(socket)
    if (!viewer) return
    if (drives(viewer) && !viewer.parked) await this.lock.settle(viewer.session, socket)
    this.people(viewer.session, socket)
    const me = await this.me()
    if (me) await audit(this.env, me.id, 'close', { who: viewer.who, device: viewer.device })
  }
  private async hello(socket: WebSocket, read?: number, shell?: string): Promise<void> {
    const met = viewerOf(socket)?.met
    const viewer = amend(socket, { seen: Date.now(), met: true })
    if (!viewer) return
    if (!met && read === undefined && shell === undefined) this.again(viewer)
    const since = shell === undefined || shell === this.shells.get(viewer.session) ? read : undefined
    this.next.set(socket, since ?? -1)
    this.ensureOpen(viewer)
    if (drives(viewer)) this.typedBy(viewer, Date.now())
    else if (maySocketType(viewer) && !this.typed.get(viewer.session)?.length) {
      this.tell({
        t: 'size',
        session: viewer.session,
        cols: viewer.cols,
        rows: viewer.rows,
      })
    }
    this.tellShell(socket, viewer.session)
    this.tell({ t: 'want', session: viewer.session, since: since ?? 0 })
    await this.roused(socket, viewer)
  }
  private tellRole(socket: WebSocket, viewer: Viewer): void {
    this.say(socket, { t: 'role', type: maySocketType(viewer), keys: true })
    this.tellShell(socket, viewer.session)
  }
  private tellShell(socket: WebSocket, session: string): void {
    const id = this.shells.get(session)
    if (id !== undefined && this.takes(session)) this.say(socket, { t: 'shell', id })
  }
  private rouse(socket: WebSocket, viewer: Viewer): void {
    if (this.link || this.rousing.has(socket)) return
    this.rousing.add(socket)
    const rousing = this.roused(socket, viewer)
      .then((error) => {
        if (error) this.say(socket, { t: 'refused', error })
      })
      .finally(() => this.rousing.delete(socket))
    aside('machine rouse', rousing)
  }
  private async roused(socket: WebSocket, viewer: Viewer): Promise<Refusal | null> {
    if (!this.link) aside('machine recover', this.recover())
    if (!['asleep', 'stopping'].includes(await this.state())) return null
    if (!viewer.owns) return 'owner'
    const refused = await this.mayWake()
    if (refused) return refused
    await this.recheck()
    if (socket.readyState === OPEN) await this.wake()
    return null
  }
  private admitted(socket: WebSocket, viewer: Viewer, size: number): boolean {
    if (!maySocketType(viewer)) {
      this.say(socket, { t: 'refused', error: 'role' })
      return false
    }
    if (size > MOST_INPUT) {
      this.say(socket, { t: 'refused', error: 'large' })
      return false
    }
    const second = Math.floor(Date.now() / 1000)
    const counted = this.rate.get(viewer.who)
    const count = counted?.second === second ? counted.count + 1 : 1
    this.rate.set(viewer.who, { second, count })
    if (count > INPUT_RATE) {
      if (count === INPUT_RATE + 1) this.say(socket, { t: 'refused', error: 'rate' })
      return false
    }
    return true
  }
  private input(socket: WebSocket, viewer: Viewer, data: Uint8Array, report: boolean, key?: Key): void {
    const { session } = viewer
    if (!this.admitted(socket, viewer, data.length)) {
      if (key) setTimeout(() => this.say(socket, { t: 'back', line: key.line, n: key.n }), 1000)
      return
    }
    if (report && !key && !this.takes(session)) return
    const now = Date.now()
    const wasTyping = now - (this.lastKey.get(viewer.who) ?? 0) < TYPING_FOR
    this.lastKey.set(viewer.who, now)
    if (viewer.owns) this.lastDevice.set(viewer.session, viewer.device)
    this.typedBy(viewer, now)
    if (key) {
      if (this.takes(session)) this.tell({ t: 'in', session, data, key: { ...key, line: `${viewer.who}/${key.line}` } })
      else this.say(socket, { t: 'back', line: key.line, n: key.n })
    } else {
      this.again(viewer)
      this.ensureOpen(viewer)
      if (!this.key(viewer.who, { t: 'in', session, data })) this.say(socket, { t: 'refused', error: 'large' })
      this.rouse(socket, viewer)
    }
    if (now - viewer.seen > SEEN_EVERY) amend(socket, { seen: now })
    this.toSession(viewer.session, { t: 'typed', who: viewer.who, seq: this.ends.get(viewer.session) ?? 0 }, socket)
    if (!wasTyping) this.people(viewer.session)
  }
  private takes(session: string): boolean {
    return this.link?.readyState === OPEN && this.opened.has(session)
  }
  private key(who: string, frame: Keys): boolean {
    if (this.takes(frame.session)) {
      this.tell(frame)
      return true
    }
    const now = Date.now()
    for (const [session, { at }] of this.early) if (now - at >= KEYS_WAIT) this.early.delete(session)
    const keys = this.early.get(frame.session)?.keys ?? []
    if (keys.reduce((sum, one) => sum + one.frame.data.length, frame.data.length) > MOST_KEYS) return false
    keys.push({ who, frame })
    this.early.set(frame.session, { at: now, keys })
    return true
  }
  private typedBy(viewer: Viewer, at: number): void {
    const list = (this.typed.get(viewer.session) ?? []).filter((one) => one.who !== viewer.who)
    list.push({ who: viewer.who, at, cols: viewer.cols, rows: viewer.rows })
    this.typed.set(viewer.session, list)
    this.applySize(viewer.session, viewer.who)
  }
  private resized(socket: WebSocket, cols: number, rows: number): void {
    const viewer = amend(socket, { cols, rows })
    const mine = viewer && this.typed.get(viewer.session)?.find((one) => one.who === viewer.who)
    if (!mine) return
    Object.assign(mine, { cols, rows })
    this.applySize(viewer.session, viewer.who)
  }
  private applySize(session: string, by: string): void {
    const size = sizeOf(this.typed.get(session) ?? [])
    if (!size) return
    const news = this.news.get(session) ?? {}
    if (news.size?.cols === size.cols && news.size.rows === size.rows) return
    const frame = { t: 'size' as const, ...size, by }
    this.news.set(session, { ...news, size: frame })
    this.tell({ t: 'size', session, ...size })
    this.toSession(session, frame)
  }
  private sizeFor(viewer: Viewer): { cols: number; rows: number } {
    return sizeOf(this.typed.get(viewer.session) ?? []) ?? { cols: viewer.cols, rows: viewer.rows }
  }
  private async resume(socket: WebSocket): Promise<void> {
    const restored = (await this.ctx.storage.get<Record<string, string | null>>(RESTORED)) ?? {}
    const viewer = viewerOf(socket)
    if (!viewer) return
    if (!viewer.owns) {
      this.say(socket, { t: 'refused', error: 'role' })
      return
    }
    const command = resumeOf(restored[viewer.session] ?? null)
    if (!command) return
    this.input(socket, viewer, encoder.encode(command), false)
    const me = await this.me()
    if (me) await audit(this.env, me.id, 'resume', { who: viewer.who, device: viewer.device })
  }
  private image(socket: WebSocket, viewer: Viewer, frame: Extract<ClientFrame, { t: 'image' }>): void {
    if (!this.admitted(socket, viewer, frame.part.length)) return
    this.ensureOpen(viewer)
    this.tell({
      t: 'image',
      session: viewer.session,
      id: frame.id,
      kind: frame.kind,
      data: fromBase64(frame.part),
      last: frame.last,
    })
    if (!this.link) aside('machine recover', this.recover())
  }
  private browse(session: string, url: string): void {
    if (!within(this.opens, OPENS_A_MINUTE)) return
    const owners = this.viewers(session).filter(
      ({ socket, viewer }) => viewer.owns && !viewer.parked && socket.readyState === OPEN,
    )
    const device = this.lastDevice.get(session)
    const chosen =
      owners.find((one) => one.viewer.device === device) ?? owners.sort((a, b) => b.viewer.seen - a.viewer.seen)[0]
    if (chosen) this.say(chosen.socket, { t: 'browse', url })
  }
  private callback(socket: WebSocket, viewer: Viewer, url: string): void {
    if (!viewer.owns) {
      this.say(socket, { t: 'refused', error: 'role' })
      return
    }
    if (!within(this.callbacks, CALLBACKS_A_MINUTE)) {
      this.say(socket, { t: 'refused', error: 'rate' })
      return
    }
    this.tell({ t: 'callback', session: viewer.session, url })
  }
  private opened = new Set<string>()
  private again(viewer: Viewer): void {
    if (maySocketType(viewer)) delete this.news.get(viewer.session)?.ended
  }
  private ensureOpen(viewer: Viewer): void {
    if (this.link?.readyState !== OPEN || this.opened.has(viewer.session)) return
    if (this.news.get(viewer.session)?.ended) return
    const size = this.sizeFor(viewer)
    if (!maySocketType(viewer)) {
      this.tell({ t: 'open', session: viewer.session, ...size, watching: true })
      return
    }
    this.opened.add(viewer.session)
    this.tell({ t: 'open', session: viewer.session, ...size })
    const typists = this.viewers(viewer.session).filter(
      (one) => one.socket.readyState === OPEN && maySocketType(one.viewer),
    )
    const early = this.early.get(viewer.session)
    this.early.delete(viewer.session)
    if (!early || Date.now() - early.at >= KEYS_WAIT) return
    for (const { who, frame } of early.keys) if (typists.some((one) => one.viewer.who === who)) this.tell(frame)
  }
  private sessions(): Promise<SessionNow[] | null> {
    if (!this.link) return Promise.resolve(null)
    const answered = new Promise<SessionNow[] | null>((resolve) => {
      this.listing.push(resolve)
      setTimeout(() => {
        resolve(null)
      }, LIST_WAIT)
    })
    this.tell({ t: 'list' })
    return answered
  }
  private tell(frame: MachineFrame): void {
    if (!this.link) return
    try {
      this.link.send(linkFrame(frame))
    } catch {
      // A link the runtime gave up on: its close handler deals with that.
    }
  }
  private dropLink(code: number, reason: string, link = this.link): void {
    this.link = null
    try {
      link?.close(code, reason)
    } catch {
      // Already closed.
    }
  }
  private async attachLink(): Promise<void> {
    const me = await this.me()
    if (!me) throw new Error('a machine that does not know its id')
    const asked = this.host.link(me.id)
    let link: WebSocket
    try {
      link = await capped(asked, LINK_LIMIT, 'link')
    } catch (error) {
      asked.then(
        (late) => {
          try {
            late.close(1000, 'late')
          } catch {
            // Closed already.
          }
        },
        () => undefined,
      )
      throw error
    }
    link.binaryType = 'arraybuffer'
    this.link = link
    this.heard = Date.now()
    this.opened = new Set()
    this.shells = new Map()
    for (const socket of this.ctx.getWebSockets()) this.next.set(socket, -1)
    link.addEventListener('message', (event: MessageEvent) => {
      if (this.link === link) this.heard = Date.now()
      const data: unknown = event.data
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data instanceof Uint8Array ? data : null
      const frame = bytes ? ordendFrameOf(bytes) : null
      if (frame && (frame.t !== 'ended' || this.link === link)) aside('machine ordend', this.fromOrdend(frame))
    })
    link.addEventListener('close', () => {
      if (this.link === link) aside('machine recover', this.recover())
    })
    const beat = setInterval(() => {
      this.pulse(link, beat)
    }, PING_EVERY)
    for (const session of (await this.ctx.storage.get<string[]>(ENDING)) ?? []) {
      this.tell({ t: 'close', session })
    }
    await this.ctx.storage.delete(ENDING)
    this.reopen()
  }
  private pulse(link: WebSocket, beat: ReturnType<typeof setInterval>): void {
    if (this.link !== link) {
      clearInterval(beat)
      return
    }
    if (Date.now() - this.heard > QUIET_FOR) {
      clearInterval(beat)
      aside('machine recover', this.recover(true))
      return
    }
    this.tell({ t: 'ping' })
  }
  private reopen(): void {
    if (!this.link) return
    const sessions = new Map<string, Viewer>()
    for (const { viewer } of this.viewers()) {
      const held = sessions.get(viewer.session)
      if (!held || (!maySocketType(held) && maySocketType(viewer))) sessions.set(viewer.session, viewer)
    }
    for (const viewer of sessions.values()) {
      this.ensureOpen(viewer)
      this.tell({ t: 'want', session: viewer.session, since: 0 })
    }
  }
  async fromOrdend(frame: OrdendFrame): Promise<void> {
    switch (frame.t) {
      case 'out':
        this.out(frame.session, frame.seq, frame.data)
        return
      case 'screen': {
        const { session, ...screen } = frame
        this.unnamed(session)
        if (screen.restored) {
          const restored = (await this.ctx.storage.get<Record<string, string | null>>(RESTORED)) ?? {}
          await this.ctx.storage.put(RESTORED, { ...restored, [session]: screen.restored.program })
        }
        for (const socket of this.ctx.getWebSockets(session)) {
          if (this.next.get(socket) === screen.seq || viewerOf(socket)?.parked) continue
          this.say(socket, screen)
          this.next.set(socket, screen.seq)
        }
        this.ends.set(session, Math.max(this.ends.get(session) ?? 0, screen.seq))
        return
      }
      case 'program': {
        const { session, ...program } = frame
        this.news.set(session, { ...this.news.get(session), program })
        this.toSession(session, program)
        return
      }
      case 'shell':
        this.shellIs(frame.session, frame.id)
        return
      case 'took': {
        const at = frame.line.lastIndexOf('/')
        const took = { t: 'took' as const, line: frame.line.slice(at + 1), n: frame.n }
        for (const { socket, viewer } of this.viewers(frame.session))
          if (viewer.who === frame.line.slice(0, at)) this.say(socket, took)
        return
      }
      case 'ended': {
        const { session, ...ended } = frame
        this.news.set(session, { ...this.news.get(session), ended })
        this.opened.delete(session)
        this.toSession(session, ended)
        const me = await this.me()
        if (me) await askHub(this.env, me.user, 'terms')
        return
      }
      case 'activity':
        this.homeBytes = frame.activity.homeBytes
        if (frame.activity.disk) this.diskIs(frame.activity.disk)
        return
      case 'saved':
        this.saved?.()
        return
      case 'pong':
        return
      case 'sessions':
        for (const resolve of this.listing.splice(0)) resolve(frame.sessions)
        return
      case 'browse':
        this.browse(frame.session, frame.url)
        return
      case 'called':
      case 'image': {
        const { session, ...said } = frame
        const hears = said.t === 'called' ? (viewer: Viewer) => viewer.owns : maySocketType
        for (const { socket, viewer } of this.viewers(session)) if (hears(viewer)) this.say(socket, said)
        return
      }
    }
  }
  private shellIs(session: string, id: string | null): void {
    this.shells.set(session, id)
    if (this.opened.has(session)) this.toSession(session, { t: 'shell', id })
  }
  private unnamed(session: string): void {
    if (!this.shells.has(session)) this.shellIs(session, null)
  }
  private out(session: string, seq: number, data: Uint8Array): void {
    this.unnamed(session)
    const end = seq + data.length
    this.ends.set(session, Math.max(this.ends.get(session) ?? 0, end))
    for (const socket of this.ctx.getWebSockets(session)) {
      const next = this.next.get(socket) ?? -1
      if (next === -1) {
        if (viewerOf(socket)?.parked) continue
        if (seq !== 0) continue
        this.say(socket, { t: 'screen', seq: 0, cols: 80, rows: 24, data: '' })
        this.send(socket, outFrame(0, data))
        this.next.set(socket, end)
        continue
      }
      if (end <= next) continue
      if (seq > next) {
        this.next.set(socket, -1)
        this.tell({ t: 'want', session, since: next })
        continue
      }
      this.send(socket, outFrame(next, data.subarray(next - seq)))
      this.next.set(socket, end)
    }
  }
  private diskIs(disk: Disk): void {
    this.disk = disk
    const full = diskFull(disk)
    if (full && !this.diskSaid) this.everybody({ t: 'note', note: 'disk' })
    this.diskSaid = full
  }
  private change<T>(work: () => Promise<T>): Promise<T> {
    this.waking = null
    return this.inTurn(async () => {
      this.changing = true
      try {
        return await work()
      } finally {
        this.changing = false
      }
    })
  }
  private recover(silent = false): Promise<void> {
    const lost = this.link
    if (this.recovering?.lost === lost) return this.recovering.done
    const done = this.change(() => this.recoverNow(lost, silent)).finally(() => {
      if (this.recovering?.done === done) this.recovering = null
    })
    this.recovering = { lost, done }
    return done
  }
  private async recoverNow(lost: WebSocket | null, silent: boolean): Promise<void> {
    if (this.link !== lost) return
    this.dropLink(4000, 'silent')
    if ((await this.state()) !== 'awake') return
    const me = await this.me()
    if (!me) return
    this.everybody({ t: 'link', up: false })
    try {
      await this.attachLink()
      await audit(this.env, me.id, 'relink')
      this.everybody({ t: 'link', up: true })
      if (silent) await this.quietAgain(me)
      return
    } catch (error) {
      await this.failed(me, 'link', error)
    }
    await this.waitFor('recover', false)
  }
  private async quietAgain(me: Me): Promise<void> {
    const now = Date.now()
    const again = now - this.relinked < SILENT_AGAIN
    this.relinked = now
    if (!again) return
    this.relinked = 0
    this.tell({ t: 'restart' })
    await audit(this.env, me.id, 'restart', { detail: 'silent' })
  }
  private async restartOrdend(who: string | null): Promise<void> {
    const me = await this.me()
    if (!me || !this.link) return
    this.tell({ t: 'restart' })
    await audit(this.env, me.id, 'restart', { who, detail: 'stopped' })
  }
  private async waitFor(why: Provision['why'], rebooted: boolean): Promise<void> {
    const now = Date.now()
    const waiting = { since: now, why, rebooted } satisfies Provision
    await Promise.all([
      this.ctx.storage.put(PROVISION, waiting),
      this.ctx.storage.setAlarm(now + nextLook(waiting, now)),
    ])
    await this.setState('starting')
  }
  private async waitForOrdend(): Promise<void> {
    const me = await this.me()
    const waiting = await this.ctx.storage.get<Provision>(PROVISION)
    if (!me || !waiting) return
    const now = Date.now()
    try {
      await this.attachLink()
    } catch {
      // Not yet: said below, once it is late.
    }
    if (this.link) {
      await this.awoke(me, now, waiting.why === 'boot' ? 'fresh' : 'restart')
      if (waiting.why === 'recover') await audit(this.env, me.id, 'relink')
      return
    }
    const waited = now - waiting.since
    if (waiting.why === 'recover' && !waiting.rebooted && waited >= REBOOT_AFTER) {
      await this.powerCycle(me)
      return
    }
    const limit = waiting.why === 'boot' ? FIRST_BOOT_LIMIT : REBOOT_LIMIT
    if (waited >= limit) {
      await this.failed(
        me,
        'link',
        new Error(`ordend did not answer in ${String(Math.round(waited / MINUTE))} minutes`),
      )
      await this.setState('asleep', 'restart')
      return
    }
    this.everybody({ t: 'machine', state: 'starting' })
    const after = Date.now()
    await this.ctx.storage.setAlarm(after + nextLook(waiting, after))
  }
  private async powerCycle(me: Me): Promise<void> {
    try {
      await capped(this.host.reboot(me.id), START_LIMIT, 'reboot')
      await audit(this.env, me.id, 'reboot')
    } catch (error) {
      await this.failed(me, 'start', error)
    }
    await this.waitFor('recover', true)
  }
  private async reboot(): Promise<void> {
    const me = await this.me()
    if (!me) return
    this.dropLink(1000, 'reboot')
    this.everybody({ t: 'machine', state: 'starting' })
    await this.powerCycle(me)
  }
  private async failed(me: Me, step: Step, error: unknown): Promise<void> {
    note(`machine ${me.id} ${step}`, error, null)
    await audit(this.env, me.id, 'failed', { detail: failureOf(step, error) }).catch((failed: unknown) => {
      note(`machine ${me.id} audit`, failed, null)
    })
  }
  wake(): Promise<void> {
    if (this.waking) return this.waking
    const waking = this.change(async () => {
      if (!this.link || (await this.state()) !== 'awake') await this.waken()
    }).finally(() => {
      if (this.waking === waking) this.waking = null
    })
    this.waking = waking
    return waking
  }
  private async waken(): Promise<void> {
    const me = await this.me()
    if (!me) return
    const refused = await this.mayWake()
    if (refused) {
      this.everybody({ t: 'refused', error: refused })
      return
    }
    const row = await this.env.DB.prepare('select server_id from machines where id = ?')
      .bind(me.id)
      .first<{ server_id: number | null }>()
    await this.recheck()
    await this.setState('starting')
    const now = Date.now()
    let step: Step = 'start'
    try {
      await capped(this.host.start(me.id, await this.bootEnv(me)), START_LIMIT, 'start')
      step = 'link'
      await this.attachLink()
    } catch (error) {
      this.link = null
      if (error instanceof HostRefused) {
        this.everybody({ t: 'refused', error: error.refusal })
        await this.setState('asleep', error.refusal === 'budget' ? 'budget' : 'restart')
        return
      }
      if (step === 'link') {
        await this.waitFor(row?.server_id ? 'recover' : 'boot', false)
        return
      }
      await this.failed(me, step, error)
      await this.setState('asleep', 'restart')
      return
    }
    await this.awoke(me, now, 'running')
  }
  private async awoke(me: Me, now: number, from: Detail): Promise<void> {
    await this.ctx.storage.setAlarm(now + MINUTE)
    await this.setState('awake')
    await this.env.DB.prepare('update machines set woke_at = ?2 where id = ?1').bind(me.id, now).run()
    await audit(this.env, me.id, 'wake', { detail: from })
  }
  private async bootEnv(me: Me): Promise<Record<string, string>> {
    const kept = await this.ctx.storage.get<string>(SECRET)
    const secret = kept ?? randomToken()
    if (!kept) await this.ctx.storage.put(SECRET, secret)
    const zone = await this.env.DB.prepare(
      `select zone from push_targets where user_id = ? and zone is not null
        order by created_at desc limit 1`,
    )
      .bind(me.user)
      .first<{ zone: string }>()
    return { ORDEND_SECRET: secret, TZ: zone?.zone ?? 'UTC' }
  }
  private async mayWake(): Promise<Refusal | null> {
    const me = await this.me()
    return me ? await whyNotWake(this.env, me.user, Date.now()) : 'gone'
  }
  async alarm(): Promise<void> {
    await onAlarm(this.ctx, 'machine alarm', () => this.look())
  }
  private async look(): Promise<void> {
    const state = await this.change(() => this.settled())
    if (state === 'starting' && (await this.ctx.storage.get<Provision>(PROVISION))) {
      await this.change(() => this.waitForOrdend())
      return
    }
    if (state !== 'awake') {
      await this.change(() => this.listed())
      return
    }
    const me = await this.me()
    if (!me) return
    const now = Date.now()
    if (!this.link) {
      await this.recover()
      if ((await this.state()) !== 'awake') return
    }
    await this.change(() => this.measured())
    await this.recheck()
    const down = await this.decide(me)
    if (down) {
      await this.sleep(down)
      return
    }
    await this.ctx.storage.setAlarm(now + MINUTE)
  }
  private async decide(me: Me): Promise<DownReason | null> {
    const service = await serviceOf(this.env)
    const row = await this.env.DB.prepare(
      `select u.online as online, m.held as held, m.state as state
         from users u left join machines m on m.user_id = u.id where u.id = ?`,
    )
      .bind(me.user)
      .first<{ online: number; held: string | null; state: MachineState | null }>()
    if (row?.state && row.state !== 'awake') await this.change(() => this.listed())
    if (row?.held) return row.held === 'flag' ? 'flag' : 'stopped'
    return service.on && row?.online === 1 ? null : 'off'
  }
  sleep(reason: DownReason): Promise<void> {
    return this.change(() => this.sleepNow(reason))
  }
  private async sleepNow(reason: DownReason): Promise<void> {
    const state = await this.state()
    const me = await this.me()
    if (!me || state === 'asleep') return
    await this.setState('stopping', reason)
    const { link } = this
    if (link) {
      const saved = new Promise<void>((resolve) => {
        this.saved = resolve
        setTimeout(resolve, SAVE_WAIT)
      })
      this.tell({ t: 'sleep' })
      this.link = null
      await saved
      this.saved = null
      this.dropLink(1000, 'asleep', link)
    }
    await this.measured()
    await this.env.DB.prepare('update machines set slept_at = ?2 where id = ?1').bind(me.id, Date.now()).run()
    await audit(this.env, me.id, 'sleep', { detail: reason })
    await this.ctx.storage.deleteAlarm()
    await this.setState('asleep', reason)
  }
  private async measured(): Promise<void> {
    const me = await this.me()
    if (!me) return
    await this.env.DB.prepare(
      `update machines set disk_used = coalesce(?2, disk_used), disk_total = coalesce(?3, disk_total),
         home_bytes = coalesce(?4, home_bytes) where id = ?1`,
    )
      .bind(me.id, this.disk?.used ?? null, this.disk?.total ?? null, this.homeBytes)
      .run()
  }
  private async recheck(): Promise<void> {
    const me = await this.me()
    if (!me) return
    await this.askSignIns()
    const sockets = this.viewers()
    if (!sockets.length) return
    this.admitOnly(sockets, await this.reachedBy(me, sockets))
    const held = new Set(sockets.flatMap(({ viewer }) => (viewer.parked ? [viewer.session] : [])))
    for (const session of held) await this.lock.settle(session)
  }
  private viewers(tag?: string): Held[] {
    return this.ctx.getWebSockets(tag).flatMap((socket) => {
      const viewer = viewerOf(socket)
      return viewer ? [{ socket, viewer }] : []
    })
  }
  private async reachedBy(me: Me, sockets: readonly Held[]): Promise<Map<string, Reached>> {
    const pairs = new Map(
      sockets.map(({ viewer: { who, term, guest } }) => [placeOf({ who, term }), { who, term, guest }]),
    )
    const reached = await reachAgain(this.env, me.id, [...pairs.values()])
    return new Map(reached.map((one) => [placeOf(one), one]))
  }
  private admitOnly(sockets: readonly Held[], reached: ReadonlyMap<string, Reached>): void {
    for (const { socket, viewer } of sockets) {
      const one = reached.get(placeOf(viewer))
      if (one?.session !== viewer.session) this.end(socket, 4403, UNREACHED)
      else this.reattach(socket, { role: one.role, owns: one.owns, typing: one.typing })
    }
  }
  private reattach(socket: WebSocket, change: Partial<Viewer>): void {
    const before = viewerOf(socket)
    const viewer = amend(socket, change)
    if (!before || !viewer) return
    if (maySocketType(before) !== maySocketType(viewer)) this.tellRole(socket, viewer)
    if (drives(viewer)) return
    if (viewer.parked) {
      amend(socket, { parked: false, lost: false })
      this.say(socket, { t: 'hold' })
    } else if (drives(before)) aside('machine hold', this.lock.settle(viewer.session))
  }
  private retype(term: string, typing: string | null): void {
    const value: Typing = typing === 'writers' ? 'writers' : 'owner'
    for (const socket of this.ctx.getWebSockets()) {
      if (viewerOf(socket)?.term === term) this.reattach(socket, { typing: value })
    }
  }
  private async askSignIns(): Promise<void> {
    const signedIn = this.viewers().filter(({ viewer }) => viewer.login)
    const live = await stillSignedIn(
      this.env,
      signedIn.map(({ viewer }) => viewer.login ?? ''),
    )
    for (const { socket, viewer } of signedIn) if (!live.has(viewer.login ?? '')) this.end(socket, 4401, 'signed out')
  }
  private async endSession(session: string): Promise<void> {
    if (this.link) this.tell({ t: 'close', session })
    else {
      const ending = (await this.ctx.storage.get<string[]>(ENDING)) ?? []
      await this.ctx.storage.put(ENDING, [...new Set([...ending, session])])
    }
    this.opened.delete(session)
    await this.lock.drop(session)
    for (const socket of this.ctx.getWebSockets(session)) {
      this.say(socket, { t: 'ended', code: null })
      this.end(socket, 4404, 'this session ended')
    }
  }
  private async erase(id: string | null): Promise<Response> {
    const me = await this.me()
    const machine = me?.id ?? id
    for (const socket of this.ctx.getWebSockets()) endRight(socket, 1008, 'no longer a machine')
    this.dropLink(1000, 'erased')
    if (machine) {
      try {
        await capped(this.host.remove(machine), START_LIMIT, 'remove')
      } catch (error) {
        note(`machine ${machine} erase`, error, null)
        return new Response('the server is still there', { status: 503 })
      }
    }
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
    return new Response(null, { status: 204 })
  }
  private async me(): Promise<Me | null> {
    return (await this.ctx.storage.get<Me>(ME)) ?? null
  }
  async state(): Promise<MachineState> {
    const { state, cutShort } = await this.stored()
    if (!cutShort || this.changing) return state
    return this.change(() => this.settled())
  }
  private async settled(): Promise<MachineState> {
    const { state, cutShort } = await this.stored()
    if (!cutShort) return state
    await this.setState('asleep', (await this.down()) ?? undefined)
    return 'asleep'
  }
  private async stored(): Promise<{ state: MachineState; cutShort: boolean }> {
    const { storage } = this.ctx
    const [state = 'asleep', waiting] = await Promise.all([storage.get<MachineState>(STATE), storage.get(PROVISION)])
    return { state, cutShort: state === 'stopping' || (state === 'starting' && !waiting) }
  }
  private async down(): Promise<DownReason | null> {
    return (await this.ctx.storage.get<DownReason>(DOWN)) ?? null
  }
  private async setState(state: MachineState, reason?: DownReason): Promise<void> {
    const { storage } = this.ctx
    await Promise.all([
      storage.put(STATE, state),
      reason ? storage.put(DOWN, reason) : storage.delete(DOWN),
      ...(state === 'starting' ? [] : [storage.delete(PROVISION)]),
    ])
    this.everybody({ t: 'machine', state, ...(reason ? { reason } : {}) })
    try {
      await this.listed()
    } catch (error) {
      note('machine state', error, null)
      await storage.setAlarm(Date.now() + MINUTE)
    }
  }
  private async listed(): Promise<void> {
    const [me, { state }] = await Promise.all([this.me(), this.stored()])
    if (!me) return
    await this.env.DB.prepare('update machines set state = ?2 where id = ?1').bind(me.id, state).run()
    await askHub(this.env, me.user, 'machine', { 'x-orden-state': state })
  }
  private people(session: string, except?: WebSocket): void {
    const now = Date.now()
    const seen = new Set<string>()
    const people = this.viewers(session).flatMap(({ socket, viewer }) => {
      if (socket === except || socket.readyState !== OPEN || viewer.parked) return []
      const key = `${viewer.who}\n${viewer.device}`
      if (seen.has(key)) return []
      seen.add(key)
      const typing = now - (this.lastKey.get(viewer.who) ?? 0) < TYPING_FOR
      return [{ who: viewer.who, device: viewer.device, typing }]
    })
    this.toSession(session, { t: 'people', people }, except)
  }
  private toSession(session: string, frame: ServerFrame, except?: WebSocket): void {
    for (const socket of this.ctx.getWebSockets(session)) {
      if (socket !== except) this.say(socket, frame)
    }
  }
  private everybody(frame: ServerFrame): void {
    for (const socket of this.ctx.getWebSockets()) this.say(socket, frame)
  }
  private say(socket: WebSocket, frame: ServerFrame): void {
    try {
      socket.send(text(frame))
    } catch {
      // Closing or closed: its close handler deals with that.
    }
  }
  private send(socket: WebSocket, bytes: Uint8Array): void {
    try {
      socket.send(bytes)
    } catch {
      // As above.
    }
  }
}
function nextLook(waiting: Provision, now: number): number {
  if (waiting.why === 'boot') return PROVISION_EVERY
  return Math.min(PROVISION_EVERY, Math.max(FIRST_LOOK, Math.round((now - waiting.since) / 2)))
}
function maySocketType(viewer: Viewer): boolean {
  return mayType(viewer.role, viewer.guest, viewer.owns, viewer.typing)
}
function drives(viewer: Viewer): boolean {
  return viewer.hold === true && maySocketType(viewer)
}
function viewerFrom(headers: Headers): Viewer {
  const role = headers.get('x-orden-role')
  return {
    who: headers.get('x-orden-who') ?? '',
    device: headers.get('x-orden-device') ?? '',
    term: headers.get('x-orden-term') ?? '',
    session: headers.get('x-orden-session') ?? '',
    guest: headers.get('x-orden-guest') === 'yes',
    role: role === 'owner' || role === 'write' || role === 'read' ? role : null,
    owns: headers.get('x-orden-owns') === 'yes',
    typing: headers.get('x-orden-typing') === 'writers' ? 'writers' : 'owner',
    cols: 80,
    rows: 24,
    seen: Date.now(),
    login: headers.get('x-orden-login') ?? '',
    name: unescaped(headers.get('x-orden-device-name') ?? ''),
  }
}
function unescaped(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return ''
  }
}
function within(counted: { minute: number; count: number }, most: number): boolean {
  const minute = Math.floor(Date.now() / MINUTE)
  if (counted.minute !== minute) {
    counted.minute = minute
    counted.count = 0
  }
  counted.count += 1
  return counted.count <= most
}
function isRefusal(value: string): value is Refusal {
  return REFUSALS.some((one) => one === value)
}
function downOf(value: string | null): DownReason {
  return value === 'flag' || value === 'off' || value === 'budget' || value === 'allowance' ? value : 'stopped'
}
export function resumeOf(program: string | null): string | null {
  if (program === 'claude') return 'claude --continue\r'
  if (program === 'codex') return 'codex resume --last\r'
  return null
}
