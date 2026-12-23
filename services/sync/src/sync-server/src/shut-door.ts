import {
  CLOSES_PROTOCOL,
  DEVICE_PROTOCOL,
  deviceOffered,
  type OfferedDevice,
  SIGNED_OUT,
  TOKEN_PROTOCOL,
} from '@orden/sync-core'

export const DEVICE = /^[A-Za-z0-9_-]{8,64}$/
const OLD_STATUS = 4000
export function deviceAtDoor(offered: string | undefined): OfferedDevice | null {
  const named = deviceOffered(offered)
  return named && DEVICE.test(named.device) ? named : null
}
export function openDoor(answer: Response | null, protocol: string): Response | null {
  if (!answer || (answer.status === 101 && !answer.webSocket)) return null
  const headers = new Headers(answer.headers)
  headers.set('sec-websocket-protocol', protocol)
  const { body, status, statusText, webSocket } = answer
  return new Response(body, { status, statusText, headers, webSocket })
}
export function offeredOf(header: string | undefined): string[] {
  return (header ?? '').split(',').map((one) => one.trim())
}
function answeredIn(offered: string | undefined): string | null {
  const all = offeredOf(offered)
  return (
    all.find((one) => one.startsWith(DEVICE_PROTOCOL)) ??
    all.find((one) => one.startsWith(TOKEN_PROTOCOL)) ??
    all.find((one) => one !== '') ??
    null
  )
}
export function shutDoor(offered: string | undefined, code: number, reason: string, said?: string): Response {
  if (code !== SIGNED_OUT && said === undefined && !offeredOf(offered).includes(CLOSES_PROTOCOL)) {
    return Response.json({ error: reason }, { status: code - OLD_STATUS })
  }
  const pair = new WebSocketPair()
  const server = pair[1]
  server.accept()
  if (said !== undefined) server.send(said)
  server.close(code, reason)
  const protocol = answeredIn(offered)
  return new Response(null, {
    status: 101,
    webSocket: pair[0],
    headers: protocol ? { 'sec-websocket-protocol': protocol } : {},
  })
}
