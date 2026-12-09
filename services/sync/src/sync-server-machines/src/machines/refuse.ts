import { type Refusal, text } from '@orden/online/wire'
import { shutDoor } from '../../../sync-server/src/api'

export const REFUSED_CLOSE = 4404
export function refuse(server: WebSocket, error: Refusal): void {
  server.accept()
  server.send(text({ t: 'refused', error }))
  server.close(REFUSED_CLOSE, error)
}
export function refusedSocket(error: Refusal, offered: string | undefined): Response {
  return shutDoor(offered, REFUSED_CLOSE, error, text({ t: 'refused', error }))
}
