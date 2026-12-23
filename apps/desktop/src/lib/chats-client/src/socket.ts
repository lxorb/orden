import type { Logged, Who } from '@orden/chats'
import { serverFrameOf, socketPath, text, type ClientFrame } from '@orden/chats/wire'
import { subprotocol } from '@orden/rooms'
import { BEAT, CLOSES_PROTOCOL, DEVICE_PROTOCOL, shutOut } from '@orden/sync-core'
import { BASE } from '../../accounts/src/api'
import { BEAT_EVERY, inFront, roomDelay } from '../../platform/src/api'

const SILENT_BEATS = 3
const OPEN_WITHIN = 10_000
export interface Heard {
  events(events: Logged[]): void
  behind(seq: number): void
  typing(who: Who, parent: string | undefined): void
  read(who: Who, seq: number): void
  here(who: Who[]): void
  profile(who: Who): void
  state(open: boolean): void
  ended(): void
}
export interface Live {
  typing(parent?: string): boolean
  read(seq: number): boolean
  close(): void
}
export interface Wire {
  send(text: string): void
  close(): void
}
export type Dial = (
  url: string,
  protocols: string[],
  on: { opened(): void; heard(text: string): void; closed(code: number): void },
) => Wire
const dialWebSocket: Dial = (url, protocols, on) => {
  const socket = new WebSocket(url, protocols)
  socket.onopen = () => on.opened()
  socket.onmessage = (event: MessageEvent<unknown>) => {
    if (typeof event.data === 'string') on.heard(event.data)
  }
  socket.onclose = (event) => on.closed(event.code)
  socket.onerror = () => undefined
  return {
    send: (said) => socket.send(said),
    close: () => {
      socket.onclose = null
      socket.onmessage = null
      socket.close()
    },
  }
}
export class ChatSocket implements Live {
  private wire: Wire | null = null
  private greeted = false
  private stopped = false
  private tries = 0
  private quiet = 0
  private retry: (() => void) | undefined
  private opening: ReturnType<typeof setTimeout> | undefined
  private beat: ReturnType<typeof setInterval> | undefined
  constructor(
    private readonly chat: string,
    private readonly token: string,
    private readonly device: string | null,
    private readonly since: () => number,
    private readonly heard: Heard,
    private readonly dial: Dial = dialWebSocket,
  ) {
    this.connect()
  }
  get open(): boolean {
    return this.greeted
  }
  typing(parent?: string): boolean {
    return this.say(parent ? { t: 'typing', parent } : { t: 'typing' })
  }
  read(seq: number): boolean {
    return this.say({ t: 'read', seq })
  }
  close(): void {
    this.stopped = true
    this.retry?.()
    this.drop()
  }
  private say(frame: ClientFrame): boolean {
    if (!this.greeted || !this.wire) return false
    try {
      this.wire.send(text(frame))
      return true
    } catch {
      return false
    }
  }
  private connect(): void {
    if (this.stopped) return
    const url = `${BASE.replace(/^http/, 'ws')}${socketPath(this.chat)}`
    const protocols = [
      subprotocol(this.token),
      ...(this.device ? [`${DEVICE_PROTOCOL}${this.device}`] : []),
      CLOSES_PROTOCOL,
    ]
    let wire: Wire | null = null
    try {
      wire = this.dial(url, protocols, {
        opened: () => {
          if (this.wire !== wire || !wire) return
          clearTimeout(this.opening)
          this.quiet = 0
          wire.send(text({ t: 'hello', since: this.since() }))
          this.greeted = true
          this.heard.state(true)
          clearInterval(this.beat)
          this.beat = setInterval(() => {
            if (this.wire !== wire) return
            this.quiet += 1
            if (this.quiet >= SILENT_BEATS) {
              this.drop()
              this.again()
              return
            }
            this.tries = 0
            try {
              wire?.send(BEAT)
            } catch {
              // Closing; its close brings the next.
            }
          }, BEAT_EVERY)
        },
        heard: (said) => {
          if (this.wire !== wire) return
          this.quiet = 0
          this.hear(said)
        },
        closed: (code) => {
          if (this.wire !== wire) return
          this.drop()
          if (shutOut(code)) {
            this.stopped = true
            this.heard.ended()
            return
          }
          this.again()
        },
      })
    } catch {
      this.again()
      return
    }
    this.wire = wire
    clearTimeout(this.opening)
    this.opening = setTimeout(() => {
      if (this.wire !== wire || this.greeted) return
      this.drop()
      this.again()
    }, OPEN_WITHIN)
  }
  private hear(said: string): void {
    const frame = serverFrameOf(said)
    if (!frame) return
    switch (frame.t) {
      case 'events':
        this.heard.events(frame.events)
        break
      case 'behind':
        this.heard.behind(frame.seq)
        break
      case 'typing':
        this.heard.typing(frame.who, frame.parent)
        break
      case 'read':
        this.heard.read(frame.who, frame.seq)
        break
      case 'here':
        this.heard.here(frame.who)
        break
      case 'profile':
        this.heard.profile(frame.who)
        break
      case 'placed':
      case 'refused':
        break
    }
  }
  private drop(): void {
    clearTimeout(this.opening)
    clearInterval(this.beat)
    this.beat = undefined
    const wire = this.wire
    this.wire = null
    if (this.greeted) {
      this.greeted = false
      this.heard.state(false)
    }
    wire?.close()
  }
  private again(): void {
    if (this.stopped || this.retry) return
    this.tries += 1
    this.retry = inFront(() => {
      this.retry = undefined
      this.connect()
    }, roomDelay(this.tries))
  }
}
