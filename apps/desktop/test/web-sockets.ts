import { BEAT, BEAT_ANSWER } from '@orden/sync-core'
import { vi } from 'vitest'

export class FakeWebSocket {
  static readonly OPEN = 1
  static made: FakeWebSocket[] = []
  readyState = 0
  bufferedAmount = 0
  answers = true
  answered = false
  readonly sent: unknown[] = []
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: ((event: { code: number }) => void) | null = null
  constructor(
    readonly url: string,
    readonly protocols: string[],
  ) {
    FakeWebSocket.made.push(this)
  }
  get gone() {
    return this.readyState === 3
  }
  get beats() {
    return this.sent.filter((one) => one === BEAT).length
  }
  get said() {
    return this.sent.filter((one) => one !== BEAT)
  }
  send(data: unknown) {
    this.sent.push(data)
    if (data === BEAT && this.answers) queueMicrotask(() => this.answer())
  }
  private answer() {
    this.answered = true
    this.hears(BEAT_ANSWER)
  }
  close() {
    this.readyState = 3
  }
  up() {
    this.readyState = 1
    this.onopen?.()
    return this
  }
  hears(data: unknown) {
    this.onmessage?.({ data })
  }
  ends(code = 1006) {
    this.readyState = 3
    this.onclose?.({ code })
  }
}
export function fakeSockets() {
  FakeWebSocket.made = []
  vi.stubGlobal('WebSocket', FakeWebSocket)
  return FakeWebSocket.made
}
export function newest(): FakeWebSocket {
  const socket = FakeWebSocket.made.at(-1)
  if (!socket) throw new Error('nothing was dialled')
  return socket
}
