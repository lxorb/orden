import { expect, test, vi } from 'vitest'
import { scrypt } from './scrypt'
import type { Asked } from './scrypt-off'

const asked: number[] = []
class Away {
  onmessage: ((event: MessageEvent) => void) | null = null
  postMessage(said: Asked) {
    const { id, password, salt, cost, length } = structuredClone(said)
    asked.push(id)
    const key = scrypt(password, salt, cost, length)
    queueMicrotask(() => this.onmessage?.({ data: { id, key } } as MessageEvent))
  }
}
vi.stubGlobal('Worker', Away)
const { scryptOffThread } = await import('./scrypt-off')
test('a password is stretched off the window’s thread, its cost read from the app’s own state', async () => {
  const password = new TextEncoder().encode('tulip')
  const salt = new Uint8Array([1, 2, 3, 4])
  const kept = new Proxy({ n: 16, r: 1, p: 1, salt: 'AQIDBA==', hash: '' }, {})
  const away = await scryptOffThread(password, salt, kept, 32)
  expect(asked).toEqual([1])
  expect([...away]).toEqual([...scrypt(password, salt, { n: 16, r: 1, p: 1 }, 32)])
})
