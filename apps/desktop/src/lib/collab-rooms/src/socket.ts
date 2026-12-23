import type { SyncSignIn } from '@orden/contracts'
import { subprotocol } from '@orden/rooms'
import { BEAT, BEAT_ANSWER, CLOSES_PROTOCOL } from '@orden/sync-core'
import { BEAT_EVERY, retrying } from '../../platform/src/api'
import { BASE } from '../../accounts/src/api'

const SILENT_BEATS = 3
const OPEN_WITHIN = 10_000
const SILENT = 4000
export interface Wire {
  opened: () => void
  heard: (message: Uint8Array) => void
  closed: (code: number, said: string) => void
}
function roomUrl(noteId: string): string {
  return `${BASE.replace(/^http/, 'ws')}/rooms/${encodeURIComponent(noteId)}`
}
export class RoomSocket {
  private socket: WebSocket | null = null
  private readonly retry = retrying(() => this.connect())
  private stopped = false
  private beat: ReturnType<typeof setInterval> | null = null
  private opening: ReturnType<typeof setTimeout> | null = null
  private quiet = 0
  private answers = false
  constructor(
    private readonly noteId: string,
    private readonly signIn: SyncSignIn,
    private readonly wire: Wire,
    private readonly offers: readonly string[] = [],
  ) {}
  get open(): boolean {
    return this.socket?.readyState === WebSocket.OPEN
  }
  start() {
    this.stopped = false
    this.connect()
  }
  send(message: Uint8Array): boolean {
    if (!this.open) return false
    this.socket?.send(message.slice())
    return true
  }
  stop() {
    this.stopped = true
    this.retry.rest()
    this.drop()
  }
  private drop() {
    if (this.beat) clearInterval(this.beat)
    this.beat = null
    if (this.opening) clearTimeout(this.opening)
    this.opening = null
    const socket = this.socket
    this.socket = null
    if (socket) {
      socket.onopen = null
      socket.onmessage = null
      socket.onclose = null
      socket.onerror = null
      socket.close()
    }
  }
  private lost(socket: WebSocket) {
    if (this.socket !== socket) return
    this.drop()
    this.wire.closed(SILENT, 'heard nothing')
    this.again()
  }
  private beating(socket: WebSocket) {
    this.quiet = 0
    this.answers = false
    if (this.beat) clearInterval(this.beat)
    this.beat = setInterval(() => {
      if (this.socket !== socket) return
      this.quiet += 1
      if (this.answers && this.quiet >= SILENT_BEATS) {
        this.lost(socket)
        return
      }
      this.retry.rest()
      try {
        socket.send(BEAT)
      } catch {
        // Closing; its close brings the next try.
      }
    }, BEAT_EVERY)
  }
  private connect() {
    if (this.stopped || !this.signIn.stands()) return
    let socket: WebSocket
    try {
      socket = this.signIn.lend(
        (token) => new WebSocket(roomUrl(this.noteId), [subprotocol(token), ...this.offers, CLOSES_PROTOCOL]),
      )
    } catch {
      this.again()
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    this.opening = setTimeout(() => {
      this.opening = null
      if (socket.readyState !== WebSocket.OPEN) this.lost(socket)
    }, OPEN_WITHIN)
    socket.onopen = () => {
      if (this.opening) clearTimeout(this.opening)
      this.opening = null
      this.beating(socket)
      this.wire.opened()
    }
    socket.onmessage = (event: MessageEvent<unknown>) => {
      this.quiet = 0
      if (event.data === BEAT_ANSWER) this.answers = true
      if (event.data instanceof ArrayBuffer) this.wire.heard(new Uint8Array(event.data))
    }
    socket.onclose = (event: CloseEvent) => {
      if (this.socket !== socket) return
      this.drop()
      this.wire.closed(event.code, event.reason)
      this.again()
    }
    socket.onerror = () => undefined
  }
  private again() {
    if (!this.stopped) this.retry.again()
  }
}
