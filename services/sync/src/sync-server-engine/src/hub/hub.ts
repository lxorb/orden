import { isWho } from '@orden/chats/wire'
import {
  closedBack,
  endRight,
  type Env,
  hooks,
  note,
  onAlarm,
  pokeFor,
  PUSH_WAITS,
  steadyEnv,
  stillSignedIn,
  turns,
} from '../../../sync-server/src/api'
import { isPad } from '../spaces/pad-id'
import { rollOn } from '../sync2/rollout'
import { markSeen, register } from './devices'
import { MINE } from './told'
import { type FromDevice, type FromHub, readFrame, say } from './frames'
import { keepPresence, presenceOf } from '../people/presence'
import { amend, type Attached, attach, attachedTo, everySocket } from './sockets'

const BEAT = 'beat'
const BEAT_ANSWER = 'ok'
const QUIET = 150_000
const TOLD_APART = 5_000
const MOST_APART = 300_000
const WHO = 'who'
const HELD = 'list-held'
const PUSH = 'push:'
const DESK_USED = 'desk-used'
const ALONE = 120_000
const DESKTOPS = ['windows', 'macos', 'linux']
const TRY_AGAIN = 1011
const ENDED = 'this device was signed out'
export interface Joining {
  device: string
  who: string
  session: string
  guest: boolean
}
interface Change {
  space: string
  from: string
  seq?: number
}
interface Held extends Change {
  missed?: number
}
interface Waiting {
  from: number
  last: number
}
const inUse = (one: Attached) => one.active && !one.closed && !one.guest
const atDesk = (one: Attached) => one.desktop && inUse(one)
export class AccountHub implements DurableObject {
  private readonly env: Env
  private readonly inTurn = turns()
  private toldAt = 0
  private holds = 0
  constructor(
    private readonly ctx: DurableObjectState,
    env: Env,
  ) {
    this.env = steadyEnv(env, ctx)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(BEAT, BEAT_ANSWER))
  }
  async fetch({ headers }: Request): Promise<Response> {
    const ask = headers.get('x-orden-hub') ?? ''
    const from = headers.get('x-orden-from') ?? ''
    const space = headers.get('x-orden-space') ?? ''
    const seq = Number(headers.get('x-orden-seq') ?? '')
    switch (ask) {
      case 'join':
        return await this.join(headers)
      case 'changed':
        if (space && Number.isSafeInteger(seq)) await this.changed({ space, from, seq })
        break
      case 'poke':
        if (space && Number.isSafeInteger(seq)) this.poke(space, seq, from)
        break
      case 'signedout':
        await this.askSignIns()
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
        const [readSeq, mentions] = ['x-orden-read', 'x-orden-mentions'].map((name) => headers.get(name))
        const mine = readSeq && mentions ? { readSeq: Number(readSeq), mentions: Number(mentions) } : {}
        if (chat && isWho(by) && Number.isSafeInteger(seq) && Number.isSafeInteger(at)) {
          this.tell({ t: 'chat', chat, seq, at, by, mention, ...mine })
        }
        break
      }
      case 'push': {
        const chat = headers.get('x-orden-chat')
        if (!chat) break
        if ((await this.deskUntil()) <= Date.now()) {
          const open = (headers.get('x-orden-open') ?? '').split(',')
          const seen = everySocket(this.ctx).some(({ attached: one }) => inUse(one) && open.includes(one.device))
          if (seen) return new Response(null, { status: PUSH_WAITS })
          break
        }
        const { from, last } = (await this.ctx.storage.get<Waiting>(PUSH + chat)) ?? { from: seq, last: seq }
        await this.ctx.storage.put(PUSH + chat, { from: Math.min(from, seq), last: Math.max(last, seq) })
        await this.planPushes()
        return new Response(null, { status: PUSH_WAITS })
      }
      case 'chats':
        this.tell({ t: 'chats', space })
        break
      case 'ai':
      case 'pass':
      case 'settings':
      case 'pad':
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
  private poke(space: string, seq: number, from: string): void {
    this.tell(isPad(space) ? { t: 'pad' } : { t: 'poke', space, seq }, (one) => one.device !== from)
  }
  private async changed(change: Change): Promise<void> {
    const held = await this.ctx.storage.get<Held>(HELD)
    if (!held && Date.now() - this.toldAt >= TOLD_APART && (await this.tellOf(change))) return
    this.holds += 1
    await this.hold(change, await this.ctx.storage.get<Held>(HELD))
    await this.wake(this.toldAt + TOLD_APART)
  }
  private async hold(change: Change, held: Held = change): Promise<void> {
    const from = held.from === change.from ? held.from : ''
    const seq = held.seq && change.seq ? held.seq : 0
    if (held === change || held.missed || from !== held.from || seq !== held.seq) {
      await this.ctx.storage.put(HELD, { space: held.space, from, seq })
    }
  }
  private async tellHeld(): Promise<void> {
    const held = await this.ctx.storage.get<Held>(HELD)
    if (!held) return
    const { holds } = this
    const told = await this.tellOf(held)
    if (this.holds !== holds) await this.wake(this.toldAt + TOLD_APART)
    else if (told) await this.ctx.storage.delete(HELD)
    else {
      const missed = (held.missed ?? 0) + 1
      await this.ctx.storage.put(HELD, { ...held, missed })
      await this.wake(this.toldAt + Math.min(TOLD_APART * 2 ** missed, MOST_APART))
    }
  }
  private async tellOf({ space, from, seq = 0 }: Change): Promise<boolean> {
    this.toldAt = Date.now()
    try {
      if (space !== MINE) return await (await pokeFor(this.env, space, seq, from))()
      this.poke(space, seq, from)
      return true
    } catch (error) {
      note(`told of ${space}`, error, null)
      return false
    }
  }
  private async join(headers: Headers): Promise<Response> {
    const pair = new WebSocketPair()
    await this.enter(pair[1], {
      device: headers.get('x-orden-device') ?? '',
      who: headers.get('x-orden-who') ?? '',
      session: headers.get('x-orden-session') ?? '',
      guest: headers.get('x-orden-guest') === 'yes',
    })
    return new Response(null, { status: 101, webSocket: pair[0] })
  }
  async enter(server: WebSocket, joining: Joining): Promise<void> {
    for (const old of this.ctx.getWebSockets(joining.device)) {
      if (old === server) continue
      const had = attachedTo(old)
      if (had) await this.deskUsed(had, this.heardFrom(old, had))
      old.close(4000, 'this device connected again')
    }
    this.ctx.acceptWebSocket(server, [joining.device])
    attach(server, { ...joining, active: true, closed: false, hello: false, desktop: false, at: Date.now() })
    await this.wake(Date.now() + QUIET + 1000)
  }
  async webSocketMessage(socket: WebSocket, message: ArrayBuffer | string): Promise<void> {
    if (typeof message !== 'string') return
    const me = attachedTo(socket)
    const frame = readFrame(message)
    if (!me || !frame) return
    amend(socket, { at: Date.now() })
    try {
      if (frame.t === 'hello') await this.hello(socket, me, frame)
      else await this.activity(socket, me, frame.t)
    } catch (error) {
      note(`hub ${frame.t}`, error, null)
      socket.close(TRY_AGAIN, 'try again')
    }
  }
  async webSocketClose(socket: WebSocket): Promise<void> {
    await closedBack(socket, () => this.left(socket))
  }
  async webSocketError(socket: WebSocket): Promise<void> {
    await this.left(socket)
  }
  private async left(socket: WebSocket): Promise<void> {
    await this.gone(socket).catch((error: unknown) => note('hub left', error, null))
  }
  async alarm(): Promise<void> {
    const work = async () => {
      await this.tellHeld()
      await this.look()
      await this.sendPushes()
    }
    await onAlarm(this.ctx, 'hub alarm', work, (at) => this.wake(at))
  }
  private async wake(at: number): Promise<void> {
    const set = await this.ctx.storage.getAlarm()
    if (set === null || at < set) await this.ctx.storage.setAlarm(at)
  }
  private async look(): Promise<void> {
    const now = Date.now()
    for (const { socket, attached } of everySocket(this.ctx)) {
      if (now - this.heardFrom(socket, attached) <= QUIET) continue
      socket.close(4408, 'went quiet')
      await this.gone(socket)
    }
    await this.askSignIns()
    const left = everySocket(this.ctx)
    if (left.length) {
      const oldest = left.reduce((least, one) => Math.min(least, this.heardFrom(one.socket, one.attached)), now)
      await this.wake(oldest + QUIET + 1000)
      return
    }
    const who = await this.ctx.storage.get(WHO)
    if (typeof who === 'string') await this.present(who)
  }
  private heardFrom(socket: WebSocket, attached: Attached): number {
    const beat = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0
    return Math.max(attached.at, beat)
  }
  private async hello(socket: WebSocket, me: Attached, frame: Extract<FromDevice, { t: 'hello' }>): Promise<void> {
    if (frame.device !== me.device) return
    const signedIn = me.guest
      ? (await stillSignedIn(this.env, [me.session])).has(me.session)
      : await register(this.env, me.who, me.session, frame)
    if (!signedIn) {
      await this.signedOut(socket, me)
      return
    }
    if (!amend(socket, { hello: true, desktop: DESKTOPS.includes(frame.platform) }) || me.guest) return
    if ((await this.ctx.storage.get(WHO)) !== me.who) await this.ctx.storage.put(WHO, me.who)
    await this.present(me.who)
    await rollOn(this.env, me.who).catch((error: unknown) => note('sync rollout', error, null))
  }
  private async activity(socket: WebSocket, me: Attached, said: 'active' | 'idle' | 'closed'): Promise<void> {
    const active = said === 'active'
    const closed = said === 'closed'
    if (me.active === active && me.closed === closed) return
    amend(socket, { active, closed })
    if (me.guest) return
    if (closed) await this.deskUsed(me, Date.now())
    await this.planPushes()
    await this.present(me.who)
  }
  private async signedOut(socket: WebSocket, me: Attached): Promise<void> {
    endRight(socket, 1008, ENDED)
    await this.gone(socket, me)
  }
  private async gone(socket: WebSocket, me = attachedTo(socket)): Promise<void> {
    if (!me || me.guest) return
    const here = everySocket(this.ctx, socket).some(({ attached }) => attached.device === me.device)
    if (me.hello && !here) await markSeen(this.env, me.who, me.device)
    await this.deskUsed(me, this.heardFrom(socket, me))
    await this.planPushes()
    await this.present(me.who, socket)
  }
  private async present(user: string, closing?: WebSocket): Promise<void> {
    await this.inTurn(() => {
      const state = presenceOf(everySocket(this.ctx, closing).map(({ attached }) => attached))
      return keepPresence(this.env, user, state)
    })
  }
  private async deskUsed(me: Attached, at: number): Promise<void> {
    if (!atDesk(me)) return
    const before = (await this.ctx.storage.get<number>(DESK_USED)) ?? 0
    if (at > before) await this.ctx.storage.put(DESK_USED, at)
  }
  private async deskUntil(): Promise<number> {
    if (everySocket(this.ctx).some(({ attached }) => atDesk(attached))) return Infinity
    return ((await this.ctx.storage.get<number>(DESK_USED)) ?? 0) + ALONE
  }
  private async planPushes(): Promise<void> {
    const until = await this.deskUntil()
    if (until === Infinity || !(await this.ctx.storage.list({ prefix: PUSH })).size) return
    await this.wake(Math.max(until, Date.now()))
  }
  private async sendPushes(): Promise<void> {
    if ((await this.deskUntil()) > Date.now()) {
      await this.planPushes()
      return
    }
    const who = (await this.ctx.storage.get<string>(WHO)) ?? ''
    let missed = 0
    for (const [key, { from, last }] of await this.ctx.storage.list<Waiting>({ prefix: PUSH })) {
      const said = { 'x-orden-push': String(from), 'x-orden-push-to': who }
      const answer = await hooks().chats.askChat(this.env, key.slice(PUSH.length), 'push', said)
      if (!answer || answer.status >= 500) missed++
      else if ((await this.ctx.storage.get<Waiting>(key))?.last === last) await this.ctx.storage.delete(key)
    }
    if (missed) throw new Error(`${missed} chats did not send a push that waited`)
  }
  private async askSignIns(): Promise<void> {
    const open = everySocket(this.ctx)
    const live = await stillSignedIn(
      this.env,
      open.map(({ attached }) => attached.session),
    )
    const ended = open.filter(({ attached }) => !live.has(attached.session))
    await Promise.all(ended.map(({ socket, attached }) => this.signedOut(socket, attached)))
  }
  private async erase(): Promise<void> {
    for (const socket of this.ctx.getWebSockets()) endRight(socket, 1008, 'no longer an account')
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }
}
