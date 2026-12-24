import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Left } from '../../ui-kit/src/api'
import type { AccountDouble, Me } from '../test/fakes'

vi.mock('./account.svelte', async () => ({
  account: (await import('../test/fakes')).accountDouble(),
}))
const server = vi.hoisted(() => ({ held: null as Promise<void> | null, asked: (): void => undefined }))
vi.mock('./calls', () => ({
  saveProfile: (me: Me, changes: Record<string, unknown>) =>
    me.ask(async () => {
      await server.held
      return changes
    }),
  saveNick: (me: Me, _space: string, nick: string) =>
    me.ask(async () => {
      await server.held
      return nick
    }),
  sendPicture: async (_me: Me, one: string) => {
    server.asked()
    await server.held
    return one
  },
  saveAvatar: (_me: Me, avatar: unknown) => Promise.resolve({ avatar }),
  dropAvatar: () => Promise.resolve({ avatar: null }),
}))
vi.mock('./encode', () => ({ faceFrom: (one: unknown) => Promise.resolve({ s: one, l: one }) }))
const { changeProfile, nameIn, removeFace, wearFace } = await import('./mine')
const account = (await import('./account.svelte')).account as unknown as AccountDouble
function hold(): () => void {
  let free: () => void = () => undefined
  server.held = new Promise((resolve) => (free = resolve))
  return free
}
beforeEach(() => {
  server.held = null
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
  test('as a picture is the one chosen last, however long an earlier one was on its way', async () => {
    const wear = (one: string) => wearFace(one as never, { left: 0, top: 0, side: 1 })
    const slow = async (one: string) => {
      const free = hold()
      const asked = new Promise<void>((resolve) => (server.asked = resolve))
      const wearing = wear(one)
      await asked
      server.held = null
      return () => (free(), wearing)
    }
    const first = await slow('first')
    await wear('second')
    await first()
    expect(account.user?.avatar).toEqual({ s: 'second', l: 'second' })
    const third = await slow('third')
    await removeFace()
    await third()
    expect(account.user?.avatar).toBeNull()
  })
})
