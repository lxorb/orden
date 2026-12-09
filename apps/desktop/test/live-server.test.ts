import { expect, test } from 'vitest'
import { request } from '../src/lib/accounts/src/client'

test('a test never reaches the live server, signed in or not (lxorb/orden-issues#1773)', async () => {
  await expect(request('/v1/protected', { token: 'stale' })).rejects.toThrow('a test may not reach the live server')
  await expect(fetch(new Request('https://sync.orden.so/v1/settings'))).rejects.toThrow('live server')
  const socket = new WebSocket('wss://orden.so/v2/hub')
  socket.onerror = () => undefined
  expect(socket.url).not.toContain('orden.so')
  socket.close()
})
