import { expect, test, vi } from 'vitest'
import type { Asked } from './scrypt-off'

const seen: string[] = []
const KEY = new Uint8Array([7, 7])
class Away {
  onmessage: ((event: MessageEvent) => void) | null = null
  postMessage(asked: Asked & { id: number }) {
    const { id } = structuredClone(asked)
    seen.push('asked')
    queueMicrotask(() => this.onmessage?.({ data: { id, answer: KEY } } as MessageEvent))
  }
  terminate() {
    seen.push('ended')
  }
}
vi.stubGlobal('Worker', Away)
const { scryptOffThread } = await import('./scrypt-off')
test('a password is stretched off the window’s thread, its cost read from the app’s own state', async () => {
  const kept = new Proxy({ n: 16, r: 1, p: 1, salt: 'AQIDBA==', hash: '' }, {})
  expect(await scryptOffThread(new Uint8Array([1]), new Uint8Array([1, 2, 3, 4]), kept, 32)).toBe(KEY)
  expect(seen).toEqual(['asked', 'ended'])
})
