import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const server = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  offline: false,
  refuses: null as string | null,
}))
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.mock('./client', async (importOriginal) => {
  const original = await importOriginal<typeof import('./client')>()
  return {
    api: {
      saveSettings: (_token: string, patch: Record<string, unknown>) => {
        if (server.offline) return Promise.reject(new Error('offline'))
        if (server.refuses !== null && server.refuses in patch) {
          return Promise.reject(new original.ApiError(400, 'refused', { error: 'refused' }))
        }
        server.sent.push(patch)
        return Promise.resolve({ settings: patch })
      },
    },
  }
})
const { account } = await import('./account.svelte')
const { AccountOwed } = await import('./account-owed')
const owed = new AccountOwed('orden:look-owed', ['chatSound', 'linkFormat', 'quietMarks'], () => undefined)
beforeEach(() => {
  held.clear()
  server.sent = []
  server.offline = false
  server.refuses = null
  account.token = 'token'
  account.user = { id: 'u1' } as typeof account.user
})
describe('what is owed to the account', () => {
  test('gathers every change made while it could not hear, and sends them together', async () => {
    server.offline = true
    owed.send({ chatSound: true })
    owed.send({ linkFormat: 'shortest' })
    await vi.waitFor(() => expect(owed.standing).toBe(true))
    server.offline = false
    await owed.settle(account.me!)
    expect(server.sent).toEqual([{ chatSound: true, linkFormat: 'shortest' }])
    expect(owed.standing).toBe(false)
  })
  test('lets go of a change the account turns down without losing the rest', async () => {
    server.offline = true
    owed.send({ chatSound: true, linkFormat: 'shortest' })
    server.offline = false
    server.refuses = 'linkFormat'
    await owed.settle(account.me!)
    expect(server.sent).toEqual([{ chatSound: true }])
    expect(owed.standing).toBe(false)
  })
  test('counts every change, so a reader can tell one came in while it waited', () => {
    const before = owed.sends
    owed.send({ quietMarks: true })
    expect(owed.sends).toBe(before + 1)
  })
})
