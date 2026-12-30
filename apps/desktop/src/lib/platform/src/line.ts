import type { SyncSignIn } from '@orden/contracts'
import { APP_PROTOCOL, BEAT, BEAT_ANSWER, CLOSES_PROTOCOL, DEVICE_PROTOCOL, TOKEN_PROTOCOL } from '@orden/sync-core'
import { BEAT_EVERY, LINK_WAITS, ROOM_WAITS } from './backoff'
import { after, BYTES_WITHIN, everyHiddenToo, inFront, longAgo, retrying, sinceNow, whenReached } from './timing'

const OPEN_WITHIN = 10_000
const FIRST_ANSWER_WITHIN = 60_000
const ANSWER_WITHIN = 20_000
const LOOK_WITHIN = 3_000
const CUT = 1006
const SILENT = 4000
export interface Address {
  url: string
  signIn: SyncSignIn
  device?: string | null | (() => Promise<string>)
  offers?: readonly string[]
}
export interface Ears {
  opened(device: string | null): void
  heard(said: string | Uint8Array): void
  closed(code: number): unknown
}
const beating = new Set<() => void>()
let stopClock: (() => void) | undefined
function onBeat(beat: () => void): () => void {
  beating.add(beat)
  stopClock ??= everyHiddenToo(() => {
    for (const one of [...beating]) one()
  }, BEAT_EVERY)
  return () => {
    beating.delete(beat)
    if (beating.size) return
    stopClock?.()
    stopClock = undefined
  }
}
export class Line {
  private socket: WebSocket | null = null
  private closed = false
  private dialled = longAgo
  private beaten = longAgo
  private answered = false
  private patience = FIRST_ANSWER_WITHIN
  private stopBeat: (() => void) | undefined
  private due = longAgo
  private stopDue: (() => void) | undefined
  private readonly stopReached = whenReached(() => this.look())
  private readonly retry = retrying(() => void this.dial(), { after: inFront })
  constructor(
    private readonly to: Address,
    private readonly ears: Ears,
  ) {
    void this.dial()
  }
  get open(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }
  send(said: string | Uint8Array): boolean {
    if (!this.open) return false
    this.socket?.send(typeof said === 'string' ? said : said.slice())
    return true
  }
  look(): void {
    if (this.open) {
      if (this.answered && this.answerWithin(LOOK_WITHIN)) this.send(BEAT)
    } else if (this.socket && this.dialled() >= LOOK_WITHIN) {
      this.lost(SILENT)
      this.retry.now()
    }
  }
  close(last?: string): void {
    if (last !== undefined) this.send(last)
    this.closed = true
    this.retry.rest()
    this.stopReached()
    this.hangUp()
  }
  private async dial(): Promise<void> {
    const { url, signIn, device, offers = [] } = this.to
    try {
      const named = typeof device === 'function' ? await device() : device
      if (this.closed || this.socket || !signIn.stands()) return
      const own = named ? [`${DEVICE_PROTOCOL}${named}`] : []
      const said = [...own, ...offers, CLOSES_PROTOCOL, `${APP_PROTOCOL}${__APP_VERSION__}`]
      const socket = signIn.lend(
        (token) => new WebSocket(url.replace(/^http/, 'ws'), [`${TOKEN_PROTOCOL}${token}`, ...said]),
      )
      this.socket = socket
      this.dialled = sinceNow()
      this.expect(OPEN_WITHIN)
      socket.binaryType = 'arraybuffer'
      socket.onopen = () => {
        this.spoke()
        this.beaten = sinceNow()
        this.answered = false
        this.stopBeat = onBeat(() => this.beat())
        this.ears.opened(named ?? null)
      }
      socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        this.spoke()
        if (data === BEAT_ANSWER) this.settled()
        else this.ears.heard(typeof data === 'string' ? data : new Uint8Array(data))
      }
      socket.onclose = ({ code }) => this.lost(code)
    } catch {
      this.again(LINK_WAITS)
    }
  }
  private settled(): void {
    this.answered = true
    this.patience = FIRST_ANSWER_WITHIN
    this.retry.rest()
  }
  private beat(): void {
    const since = this.beaten()
    if (since < BEAT_EVERY / 2) return
    this.beaten = sinceNow()
    this.send(BEAT)
    this.answerWithin(this.answered ? (since > 2 * BEAT_EVERY ? LOOK_WITHIN : ANSWER_WITHIN) : this.patience)
  }
  private answerWithin(within: number): boolean {
    const sooner = within < this.due()
    if (sooner) this.expect(within)
    return sooner
  }
  private expect(within: number, unsent = Infinity): void {
    this.spoke()
    const passed = sinceNow()
    this.due = () => within - passed()
    this.stopDue = after(() => {
      const left = this.open ? (this.socket?.bufferedAmount ?? 0) : 0
      if (left > 0 && left < unsent) this.expect(ANSWER_WITHIN, left)
      else this.silent()
    }, within)
  }
  private silent(): void {
    if (this.open && !this.answered) this.patience = Math.min(2 * this.patience, BYTES_WITHIN)
    this.lost(SILENT)
  }
  private spoke(): void {
    this.stopDue?.()
    this.due = longAgo
  }
  private hangUp(): void {
    this.spoke()
    this.stopBeat?.()
    const { socket } = this
    this.socket = null
    if (!socket) return
    socket.onopen = socket.onmessage = socket.onclose = null
    socket.close()
  }
  private lost(code: number): void {
    this.hangUp()
    const again = () => this.again(code === CUT || code === SILENT ? LINK_WAITS : ROOM_WAITS)
    const settled = this.ears.closed(code)
    if (settled instanceof Promise) settled.then(again, again)
    else again()
  }
  private again(waits: typeof LINK_WAITS): void {
    if (!this.closed) this.retry.again(waits)
  }
}
