import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Left } from '../../ui-kit/src/api'
import type { AccountDouble, Me } from '../test/fakes'

vi.mock('./account.svelte', async () => ({
  account: (await import('../test/fakes')).accountDouble(),
}))
const server = vi.hoisted(() => ({ held: null as Promise<void> | null, refuses: false }))
vi.mock('./calls', () => ({
  saveProfile: (me: Me, changes: Record<string, unknown>) =>
    me.ask(async () => {
      await server.held
      if (server.refuses) throw new Error('refused')
      return changes
    }),
  saveNick: (me: Me, _space: string, nick: string) =>
    me.ask(async () => {
      await server.held
      return nick
    }),
  saveAvatar: () => Promise.resolve({}),
  dropAvatar: () => Promise.resolve({ avatar: null }),
}))
const { chooseAvailability, changeProfile, nameIn } = await import('./mine')
const account = (await import('./account.svelte')).account as unknown as AccountDouble
function hold(): () => void {
  let free: () => void = () => undefined
  server.held = new Promise((resolve) => (free = resolve))
  return free
}
beforeEach(() => {
  server.held = null
  server.refuses = false
  account.signInAs('a')
})
describe('what this account says of itself', () => {
  test('is worn the moment the account takes it', async () => {
    await changeProfile({ bio: 'Writes things' })
    expect(account.user?.bio).toBe('Writes things')
  })
  test('is never worn by the next account when the last one asked', async () => {
    const free = hold()
    const changing = changeProfile({ bio: 'Writes things' })
    account.signInAs('b')
    free()
    await expect(changing).rejects.toBeInstanceOf(Left)
    expect(account.user?.id).toBe('b')
    expect(account.user?.bio).toBeUndefined()
  })
  test('as a name in a space is never worn by the next account when the last one asked', async () => {
    const free = hold()
    const naming = nameIn('space-1', 'Ada')
    account.signInAs('b')
    free()
    await expect(naming).rejects.toBeInstanceOf(Left)
    expect(account.user?.nicks).toBeUndefined()
  })
  test('as an availability shows at once, and goes back when the server refuses it', async () => {
    const free = hold()
    const choosing = chooseAvailability('dnd')
    expect(account.user?.availability).toBe('dnd')
    free()
    await choosing
    expect(account.user?.availability).toBe('dnd')
    server.refuses = true
    await expect(chooseAvailability('offline')).rejects.toThrow('refused')
    expect(account.user?.availability).toBe('dnd')
  })
})
