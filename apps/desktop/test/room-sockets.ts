import type { SyncSignIn } from '@orden/contracts'

interface Wire {
  opened: () => void
  heard: (message: Uint8Array) => void
  closed: (code: number, said: string) => void
}
export const opened: FakeSocket[] = []
export class FakeSocket {
  private sent: Uint8Array[] = []
  private up = false
  stopped = false
  constructor(
    readonly noteId: string,
    readonly signIn: SyncSignIn,
    readonly wire: Wire,
    readonly offers: readonly string[] = [],
  ) {
    opened.push(this)
  }
  get open(): boolean {
    return this.up
  }
  arrive() {
    this.up = true
    this.wire.opened()
  }
  went(code: number, said = '') {
    this.up = false
    this.wire.closed(code, said)
  }
  take(): Uint8Array[] {
    return this.sent.splice(0)
  }
  start() {
    // The real one connects here; this one waits to be told it is up.
  }
  send(message: Uint8Array): boolean {
    if (this.up) this.sent.push(message)
    return this.up
  }
  stop() {
    this.up = false
    this.stopped = true
  }
}
export function latest(): FakeSocket {
  const socket = opened.at(-1)
  if (!socket) throw new Error('no socket was opened')
  return socket
}
