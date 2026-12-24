import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/storage'

const server = vi.hoisted(() => ({ sent: [] as Record<string, unknown>[], offline: false }))
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.mock('../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/client')>()),
  api: {
    saveSettings: (_token: string, patch: Record<string, unknown>) => {
      if (server.offline) return Promise.reject(new Error('offline'))
      server.sent.push(patch)
      return Promise.resolve({ settings: patch })
    },
  },
}))
const { account } = await import('../../accounts/src/api')
const { chooseWeekStart, weekChosen } = await import('../../week/src/api')
const { setWeekStart } = await import('./week')
const { receiveWeekStart } = await import('./week-owed')
const signIn = (id: string) => {
  account.token = id
  account.user = { id } as typeof account.user
}
beforeEach(() => {
  chooseWeekStart(null)
  held.clear()
  server.sent = []
  server.offline = false
  signIn('a')
})
test('the first day of the week goes to the account, and one picked elsewhere is taken', async () => {
  setWeekStart(1)
  await vi.waitFor(() => expect(server.sent).toEqual([{ weekStart: 1 }]))
  await vi.waitFor(() => expect(held.has('orden:week-start-owed')).toBe(false))
  receiveWeekStart({ weekStart: 0 })
  expect(weekChosen()).toBe(0)
  receiveWeekStart({})
  expect(weekChosen()).toBe(0)
  receiveWeekStart({ weekStart: null })
  expect(weekChosen()).toBeNull()
})
test('one picked offline is sent later rather than undone by the account’s older one', async () => {
  server.offline = true
  setWeekStart(1)
  await vi.waitFor(() => expect(held.has('orden:week-start-owed')).toBe(true))
  await new Promise((done) => setTimeout(done))
  server.offline = false
  receiveWeekStart({ weekStart: 0 })
  expect(weekChosen()).toBe(1)
  await vi.waitFor(() => expect(server.sent).toEqual([{ weekStart: 1 }]))
})
test('the next account on the device starts from the system’s', () => {
  receiveWeekStart({ weekStart: 1 })
  signIn('b')
  receiveWeekStart({})
  expect(weekChosen()).toBeNull()
})
