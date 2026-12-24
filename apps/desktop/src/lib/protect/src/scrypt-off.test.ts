import { expect, test, vi } from 'vitest'
import { scrypt } from './scrypt'
import type { Asked } from './scrypt-off'

const seen: string[] = []
class Away {
  onmessage: ((event: MessageEvent) => void) | null = null
  postMessage(asked: Asked) {
    const key = scrypt(...structuredClone(asked))
    seen.push('asked')
    queueMicrotask(() => this.onmessage?.({ data: key } as MessageEvent))
  }
  terminate() {
    seen.push('ended')
  }
}
vi.stubGlobal('Worker', Away)
const { scryptOffThread } = await import('./scrypt-off')
test('a password is stretched off the window’s thread, its cost read from the app’s own state', async () => {
  const password = new TextEncoder().encode('tulip')
  const salt = new Uint8Array([1, 2, 3, 4])
  const kept = new Proxy({ n: 16, r: 1, p: 1, salt: 'AQIDBA==', hash: '' }, {})
  const away = await scryptOffThread(password, salt, kept, 32)
  expect(seen).toEqual(['asked', 'ended'])
  expect([...away]).toEqual([...scrypt(password, salt, { n: 16, r: 1, p: 1 }, 32)])
})
