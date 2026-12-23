import { expect, test } from 'vitest'
import { type Holder, SocketLock } from '../src/sync-server/src/locks/sockets'

interface Viewer extends Holder {
  role: string
}
test('the lock writes only whether a viewer is parked, so what else changed meanwhile stays', async () => {
  const held = new Map<string, unknown>()
  let viewer: Viewer = { session: 's', device: 'd', who: 'user:ann', seen: Date.now(), role: 'write' }
  const socket = {
    readyState: 1,
    serializeAttachment: (now: Viewer) => {
      viewer = now
    },
  } as unknown as WebSocket
  const storage = {
    get: (key: string) => {
      viewer = { ...viewer, role: 'read' }
      return Promise.resolve(held.get(key))
    },
    put: (key: string, value: unknown) => Promise.resolve(void held.set(key, value)),
    delete: (key: string) => Promise.resolve(held.delete(key)),
  }
  const ctx = { storage, getWebSockets: () => [socket], getWebSocketAutoResponseTimestamp: () => null }
  const lock = new SocketLock<Viewer>({
    ctx: ctx as unknown as DurableObjectState,
    viewerOf: () => viewer,
    drives: () => true,
    say: () => undefined,
  })
  expect(await lock.claim(socket, false)).toBe(true)
  expect(viewer).toMatchObject({ parked: false, lost: false, role: 'read' })
})
