export interface Shut {
  code: number
  reason: string
  said: string[]
}
export class DoorSocket {
  accepted = false
  readonly said: string[] = []
  shut: Shut | null = null
  accept() {
    this.accepted = true
  }
  send(text: string) {
    if (!this.accepted) throw new Error('sent on a socket never accepted')
    this.said.push(text)
  }
  close(code: number, reason: string) {
    if (!this.accepted) throw new Error('closed a socket never accepted')
    this.shut = { code, reason, said: [...this.said] }
  }
}
class DoorPair {
  readonly 0: DoorSocket
  readonly 1: DoorSocket
  constructor() {
    const socket = new DoorSocket()
    this[0] = socket
    this[1] = socket
  }
}
const Plain = globalThis.Response
class Upgrading extends Plain {
  static override [Symbol.hasInstance](made: unknown): boolean {
    return made instanceof Plain
  }
  constructor(body?: BodyInit | null, init?: ResponseInit & { webSocket?: unknown }) {
    const upgraded = init?.status === 101
    super(body, upgraded ? { status: 200, headers: new Headers(init.headers) } : init)
    if (!upgraded) return
    Object.defineProperty(this, 'status', { value: 101 })
    Object.defineProperty(this, 'webSocket', { value: init.webSocket })
  }
}
if (!('WebSocketPair' in globalThis)) Object.assign(globalThis, { WebSocketPair: DoorPair, Response: Upgrading })
export function shutOf(response: Response): Shut | null {
  const socket = (response as { webSocket?: unknown }).webSocket
  return socket instanceof DoorSocket ? socket.shut : null
}
