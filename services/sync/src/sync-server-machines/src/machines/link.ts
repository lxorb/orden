import { wait } from '../../../sync-server/src/api'

export const SECRET = 'secret'
export async function linked(
  ask: () => Promise<Response>,
  tries = 1,
  pause = 0,
  settled: readonly number[] = [],
): Promise<WebSocket> {
  let last: unknown = null
  for (let tried = 0; tried < tries; tried++) {
    if (tried) await wait(pause)
    try {
      const { status, webSocket } = await ask()
      if (webSocket) {
        webSocket.accept()
        return webSocket
      }
      last = new Error(`ordend answered ${String(status)}`)
      if (settled.includes(status)) break
    } catch (error) {
      last = error
    }
  }
  throw last instanceof Error ? last : new Error('ordend did not answer')
}
