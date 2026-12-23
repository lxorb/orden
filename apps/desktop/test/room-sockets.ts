import type { SyncSignIn } from '@orden/contracts'
import { receive, TEXT } from '@orden/rooms'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { signedIn } from './signed-in'

interface Wire {
  opened: () => void
  heard: (message: Uint8Array) => void
  closed: (code: number) => void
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
  went(code: number) {
    this.up = false
    this.wire.closed(code)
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
export class Server {
  readonly doc = new Y.Doc()
  protected readonly awareness = new Awareness(this.doc)
  constructor(words = '') {
    if (words) this.doc.getText(TEXT).insert(0, words)
  }
  answer(message: Uint8Array): Uint8Array | null {
    return receive(message, this.doc, this.awareness, 'socket')
  }
  get words(): string {
    return this.doc.getText(TEXT).toJSON()
  }
}
export const entering = () => ({
  noteId: 'n1',
  signIn: signedIn('session'),
  who: { name: 'Mac', accent: 'blue' },
  scheme: 'dark' as const,
  onPeers: () => undefined,
  gone: () => undefined,
  refused: () => undefined,
  shut: () => undefined,
})
