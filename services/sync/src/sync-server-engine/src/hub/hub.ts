import { isWho } from '@orden/chats/wire'
import { closedBack, type Env, guestSignedIn, note, steadyEnv } from '../../../sync-server/src/api'
import { rollOn } from '../sync2/rollout'
import { markSeen, register } from './devices'
import { type FromDevice, type FromHub, readFrame, say } from './frames'
import { keepPresence, presenceOf } from '../people/presence'
import { type Attached, attach, attachedTo, everySocket } from './sockets'

const BEAT = 'beat'
const BEAT_ANSWER = 'ok'
const QUIET = 150_000
const WHO = 'who'
export interface Joining {
  device: string
  who: string
  session: string
  guest: boolean
}
export class AccountHub implements DurableObject {
  private readonly env: Env
  constructor(
    private readonly ctx: DurableObjectState,
    env: Env,
  ) {
    this.env = steadyEnv(env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT_ANSWER))
  }
  async fetch({ headers }: Request): Promise<Response> {
    const ask = headers.get('x-orden-hub') ?? ''
    const from = headers.get('x-orden-from') ?? ''
    const space = headers.get('x-orden-space') ?? ''
    const seq = Number(headers.get('x-orden-seq') ?? '')
    switch (ask) {
      case 'join':
        return this.join(headers)
      case 'poke':
        if (space && Number.isSafeInteger(seq)) this.tell({ t: 'poke', space, seq }, (one) => one.device !== from)
        break
      case 'revoke':
        this.revoke(headers)
        break
      case 'erase':
        await this.erase()
        break
      case 'machine': {
        const state = headers.get('x-orden-state')
        if (state === 'asleep' || state === 'starting' || state === 'awake' || state === 'stopping') {
          this.tell({ t: 'machine', state }, (one) => !one.guest)
        }
        break
      }
      case 'terms':
        this.tell({ t: 'terms' }, (one) => !one.guest)
        break
      case 'chat': {
        const chat = headers.get('x-orden-chat') ?? ''
        const at = Number(headers.get('x-orden-at') ?? '')
        const by = headers.get('x-orden-by')
        const mention = headers.get('x-orden-mention') === 'yes'
        if (chat && isWho(by) && Number.isSafeInteger(seq) && Number.isSafeInteger(at)) {
          this.tell({ t: 'chat', chat, seq, at, by, mention })
        }
        break
      }
      case 'chats':
        if (space) this.tell({ t: 'chats', space })
        break
      case 'ai':
      case 'pass':
      case 'settings':
      case 'me':
        this.tell({ t: ask }, (one) => !one.guest && one.device !== from)
        break
      default:
        return new Response('not something a hub does', { status: 400 })
    }
    return new Response(null, { status: 204 })
  }
  private tell(frame: FromHub, hears: (one: Attached) => boolean = () => true): void {
    for (const { socket, attached } of everySocket(this.ctx)) if (hears(attached)) say(socket, frame)
  }
  private join(headers: Headers): Response {
    const pair = new WebSocketPair()
    this.enter(pair[1], {
      device: headers.get('x-orden-device') ?? '',
      who: headers.get('x-orden-who') ?? '',
      session: headers.get('x-orden-session') ?? '',
      guest: headers.get('x-orden-guest') === 'yes',
    })
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
  enter(server: WebSocket, joining: Joining): void {
    for (const old of this.ctx.getWebSockets(joining.device)) {
      if (old !== server) old.close(4000, 'this device connected again')
    }
    this.ctx.acceptWebSocket(server, [joining.device])
    attach(server, { ...joining, active: true, closed: false, hello: false, at: Date.now() })
  }
  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message !== 'string') return
    const held = attachedTo(socket)
    const frame = readFrame(message)
    if (!held || !frame) return
    const me = { ...held, at: Date.now() }
    attach(socket, me)
    if (frame.t === 'hello') await this.hello(socket, me, frame)
    else await this.activity(socket, me, frame.t)
  }
  async webSocketClose(socket: WebSocket): Promise<void> {
    await closedBack(socket, () => this.gone(socket))
  }
  async webSocketError(socket: WebSocket): Promise<void> {
    await this.gone(socket)
  }
  async alarm(): Promise<void> {
    const now = Date.now()
    let swept = false
    for (const { socket, attached } of everySocket(this.ctx)) {
      if (now - this.heardFrom(socket, attached) <= QUIET) continue
      socket.close(4408, 'went quiet')
      await this.gone(socket)
      swept = true
    }
    const left = everySocket(this.ctx).filter(({ attached }) => !attached.guest)
    if (left.length) {
      const heard = left.map(({ socket, attached }) => this.heardFrom(socket, attached))
      await this.ctx.storage.setAlarm(Math.min(now, ...heard) + QUIET + 1000)
      return
    }
    const who = await this.ctx.storage.get(WHO)
    if (!swept && typeof who === 'string') await keepPresence(this.env, who, 'offline')
  }
  private heardFrom(socket: WebSocket, attached: Attached): number {
    const beat = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0
    return Math.max(attached.at, beat)
  }
  private async watch(who: string): Promise<void> {
    if ((await this.ctx.storage.get(WHO)) !== who) await this.ctx.storage.put(WHO, who)
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(Date.now() + QUIET + 1000)
  }
  private async hello(socket: WebSocket, me: Attached, frame: Extract<FromDevice, { t: 'hello' }>): Promise<void> {
    if (frame.device !== me.device) return
    const signedIn = me.guest
      ? await guestSignedIn(this.env, me.who, me.session)
      : await register(this.env, me.who, me.session, frame)
    if (!signedIn) {
      socket.close(1008, 'this device was signed out')
      return
    }
    attach(socket, { ...me, hello: true })
    if (me.guest) return
    await this.present(me.who)
    await this.watch(me.who)
    await rollOn(this.env, me.who).catch((error: unknown) => note('sync rollout', error, null))
  }
  private async activity(socket: WebSocket, me: Attached, said: 'active' | 'idle' | 'closed'): Promise<void> {
    const active = said === 'active'
    const closed = said === 'closed'
    if (me.active === active && me.closed === closed) return
    attach(socket, { ...me, active, closed })
    if (!me.guest) await this.present(me.who)
  }
  private async gone(socket: WebSocket): Promise<void> {
    const me = attachedTo(socket)
    if (!me || me.guest) return
    const here = everySocket(this.ctx, socket).some(({ attached }) => attached.device === me.device)
    if (me.hello && !here) await markSeen(this.env, me.who, me.device)
    await this.present(me.who, socket)
  }
  private async present(user: string, closing?: WebSocket): Promise<void> {
    const state = presenceOf(everySocket(this.ctx, closing).map(({ attached }) => attached))
    await keepPresence(this.env, user, state)
  }
  private revoke(headers: Headers): void {
    const device = headers.get('x-orden-device')
    const sessions = headers.get('x-orden-sessions')?.split(',') ?? []
    for (const { socket, attached } of everySocket(this.ctx)) {
      if (attached.device === device || sessions.includes(attached.session)) {
        socket.close(1008, 'this device was signed out')
      }
    }
  }
  private async erase(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'no longer an account')
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }
}
