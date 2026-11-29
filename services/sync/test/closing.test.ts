import { describe, expect, test, vi } from 'vitest'
import { closedBack } from '../src/sync-server/src/api'

function socket(refuses = false) {
  return {
    close: vi.fn((code?: number) => {
      if (refuses || code === 1005 || code === 1006 || code === 1015)
        throw new TypeError('Invalid WebSocket close code')
    }),
  }
}
describe('a socket the device closed (lxorb/orden-issues#1508)', () => {
  test('is closed back with 1000 once what its going takes is done', async () => {
    const said: string[] = []
    const one = socket()
    one.close.mockImplementation(() => void said.push('closed'))
    await closedBack(one as unknown as WebSocket, () => Promise.resolve(void said.push('forgotten')))
    expect(said).toEqual(['forgotten', 'closed'])
    expect(one.close.mock.calls).toEqual([[1000]])
  })
  test('that cannot be closed again does not throw', async () => {
    const one = socket(true)
    await expect(closedBack(one as unknown as WebSocket, () => Promise.resolve())).resolves.toBeUndefined()
    expect(one.close).toHaveBeenCalledOnce()
  })
  test('is closed back even when its going fails, and the failure is not hidden', async () => {
    const one = socket(true)
    const failing = closedBack(one as unknown as WebSocket, () => Promise.reject(new Error('storage went')))
    await expect(failing).rejects.toThrow('storage went')
    expect(one.close).toHaveBeenCalledOnce()
  })
})
