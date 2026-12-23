import { isObject } from '../../../sync-server/src/api'

export interface Attached {
  device: string
  who: string
  session: string
  guest: boolean
  active: boolean
  closed: boolean
  hello: boolean
  at: number
}
const OPEN = 1
export function attachedTo(socket: WebSocket): Attached | null {
  const one: unknown = socket.deserializeAttachment()
  if (!isObject(one) || typeof one.device !== 'string' || typeof one.who !== 'string') return null
  return {
    device: one.device,
    who: one.who,
    session: typeof one.session === 'string' ? one.session : '',
    guest: one.guest === true,
    active: one.active !== false,
    closed: one.closed === true,
    hello: one.hello === true,
    at: typeof one.at === 'number' ? one.at : 0,
  }
}
export function attach(socket: WebSocket, attached: Attached): void {
  socket.serializeAttachment(attached)
}
export function amend(socket: WebSocket, change: Partial<Attached>): void {
  const held = attachedTo(socket)
  if (held) attach(socket, { ...held, ...change })
}
export interface Runtime {
  getWebSockets(tag?: string): WebSocket[]
}
export function everySocket(runtime: Runtime, except?: WebSocket): { socket: WebSocket; attached: Attached }[] {
  return runtime.getWebSockets().flatMap((socket) => {
    const attached = attachedTo(socket)
    return socket !== except && socket.readyState === OPEN && attached ? [{ socket, attached }] : []
  })
}
