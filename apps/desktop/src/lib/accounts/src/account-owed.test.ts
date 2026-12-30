import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const server = vi.hoisted(() => ({
  sent: [] as Record<string, unknown>[],
  offline: false,
  holds: {},
}))
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.mock('./client', () => ({
  api: {
    saveSettings: (_token: string, patch: Record<string, unknown>) => {
      if (server.offline) return Promise.reject(new Error('offline'))
      server.sent.push(patch)
      return Promise.resolve({ settings: { ...patch, ...server.holds } })
    },
  },
  turnedDown: () => false,
}))
const { account } = await import('./account.svelte')
const { AccountOwed } = await import('./account-owed')
const taken = vi.fn()
const owed = new AccountOwed('orden:look-owed', ['chatSound', 'linkFormat', 'quietMarks'], taken)
beforeEach(() => {
  held.clear()
  server.sent = []
  server.offline = false
  server.holds = {}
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
  test('shows at once what the account holds where it did not take a change', async () => {
    server.offline = true
    owed.send({ chatSound: true, linkFormat: 'shortest' })
    server.offline = false
    server.holds = { linkFormat: 'relative' }
    await owed.settle(account.me!)
    expect(taken).toHaveBeenLastCalledWith({ chatSound: true, linkFormat: 'relative' })
    expect(owed.standing).toBe(false)
  })
  test('counts every change, so a reader can tell one came in while it waited', () => {
    const before = owed.sends
    owed.send({ quietMarks: true })
    expect(owed.sends).toBe(before + 1)
  })
})
