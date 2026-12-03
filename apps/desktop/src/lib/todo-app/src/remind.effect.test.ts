import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const server = vi.hoisted((): { saved: unknown[]; held: Record<string, unknown> } => ({ saved: [], held: {} }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: {
      settings: () => Promise.resolve({ settings: { ...server.held } }),
      saveSettings: (_token: string, patch: Record<string, unknown>) => {
        server.saved.push(patch)
        Object.assign(server.held, patch)
        return Promise.resolve({ settings: { ...server.held } })
      },
    },
  }
})
const { account } = await import('../../accounts/src/api')
const { Reminders } = await import('./remind.svelte')
const kept = new Map<string, string>()
let stop: (() => void) | undefined
beforeEach(() => {
  localStorage.clear()
  kept.clear()
  server.saved = []
  server.held = {}
  stop = providePort('sync.storage', {
    text: (key: string) => kept.get(key) ?? null,
    keepText: (key: string, value: string) => void kept.set(key, value),
  } as never)
  account.token = 'token'
  account.user = { id: 'wren', email: 'wren@example.com' } as typeof account.user
})
afterEach(() => {
  stop?.()
  account.token = null
  account.user = null
})
const settle = () => vi.waitFor(() => expect(server.saved.length).toBeGreaterThan(0))
describe('the reminders of Orden Todo', () => {
  test('take the time the account keeps, and Off as off', async () => {
    const reminders = new Reminders()
    expect([reminders.before, reminders.on]).toEqual([0, true])
    server.held = { remindBefore: 15 }
    await reminders.hear()
    expect(reminders.before).toBe(15)
    server.held = { remindBefore: -1 }
    await reminders.hear()
    expect(reminders.on).toBe(false)
  })
  test('tell the account a time picked here, and refuse one it does not offer', async () => {
    const reminders = new Reminders()
    reminders.set(7)
    expect(reminders.before).toBe(0)
    reminders.set(60)
    await settle()
    expect(server.saved).toEqual([{ remindBefore: 60 }])
  })
  test('switched off before they followed the account stay off and say so once, unless the account says a time', async () => {
    kept.set('orden:todo-reminders', 'off')
    const reminders = new Reminders()
    expect(reminders.on).toBe(false)
    await reminders.hear()
    await settle()
    expect(server.saved).toEqual([{ remindBefore: -1 }])
    expect(kept.get('orden:todo-reminders')).toBe('on')
    server.held = { remindBefore: 5 }
    kept.set('orden:todo-reminders', 'off')
    const other = new Reminders()
    await other.hear()
    expect(other.before).toBe(5)
  })
})
