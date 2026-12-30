import type { ChatPoke } from '@orden/chats/wire'
import { DEVICE, objectIn } from '../../../sync-server/src/api'

const MOST_FRAME = 4096
const MOST_NAME = 120
const MOST_PLATFORM = 24
const MOST_APP = 32
export type FromDevice =
  { t: 'hello'; device: string; name: string; platform: string; app: string } | { t: 'active' | 'idle' | 'closed' }
export type FromHub =
  | { t: 'poke'; space: string; seq: number }
  | { t: 'machine'; state: 'asleep' | 'starting' | 'awake' | 'stopping' }
  | { t: 'terms' | 'ai' | 'pass' | 'settings' | 'me' | 'pad' }
  | { t: 'chats'; space: string }
  | ChatPoke
function text(value: unknown, most: number): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  return trimmed && trimmed.length <= most ? trimmed : null
}
export function readFrame(said: string): FromDevice | null {
  if (said.length > MOST_FRAME) return null
  const fields = objectIn(said)
  switch (fields?.t) {
    case 'active':
    case 'idle':
    case 'closed':
      return { t: fields.t }
    case 'hello': {
      const { device } = fields
      const name = text(fields.name, MOST_NAME)
      const platform = text(fields.platform, MOST_PLATFORM)
      const app = text(fields.app, MOST_APP)
      if (typeof device !== 'string' || !DEVICE.test(device) || !name || !platform || !app) return null
      return { t: 'hello', device, name, platform, app }
    }
    default:
      return null
  }
}
export function say(socket: WebSocket, frame: FromHub): void {
  try {
    socket.send(JSON.stringify(frame))
  } catch {
    // Closing or closed: see above.
  }
}
