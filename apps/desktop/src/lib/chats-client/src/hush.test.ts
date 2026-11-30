import { describe, expect, it, vi } from 'vitest'

const saved = vi.hoisted(() => [] as Record<string, unknown>[])
vi.mock('../../accounts/src/account.svelte', () => ({
  account: { accountToken: 'token', forgetWithSession: () => undefined, holdsNoAccount: () => undefined },
}))
vi.mock('../../accounts/src/client', () => ({
  api: {
    saveSettings: (_token: string, patch: Record<string, unknown>) => {
      saved.push(patch)
      return Promise.resolve({ settings: {} })
    },
  },
}))
const kept = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
})
const { hush, WEEKDAYS } = await import('./hush.svelte')
describe('hush', () => {
  it('keeps hours that read, and null for every hour', () => {
    hush.setHours({ days: WEEKDAYS, from: 540, to: 1080 })
    expect(saved.at(-1)).toEqual({ chatHours: { days: WEEKDAYS, from: 540, to: 1080 } })
    hush.setHours({ days: [9], from: 0, to: 0 })
    expect(hush.hours).toEqual({ days: WEEKDAYS, from: 540, to: 1080 })
    hush.setHours(null)
    expect(hush.hours).toBeNull()
  })
  it('takes over what the account holds, and only what reads', () => {
    hush.receive({
      chatHours: { days: [0, 6], from: 600, to: 1200 },
      chatPreviews: false,
      chatSound: true,
    })
    expect([hush.hours, hush.previews, hush.sound]).toEqual([{ days: [0, 6], from: 600, to: 1200 }, false, true])
    hush.receive({})
    expect(hush.hours).toEqual({ days: [0, 6], from: 600, to: 1200 })
    hush.receive({ chatHours: null })
    expect(hush.hours).toBeNull()
  })
  it('passes over keywords an account kept from before, and keeps none (lxorb/orden-issues#1918)', () => {
    hush.receive({ chatKeywords: ['deadline'], chatSound: false } as Parameters<typeof hush.receive>[0])
    expect(hush.sound).toBe(false)
    expect('keywords' in hush).toBe(false)
    expect(JSON.parse(kept.get('orden.chat-hush') ?? '{}')).not.toHaveProperty('keywords')
  })
})
