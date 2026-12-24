import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Left } from '../../ui-kit/src/api'
import type { AccountDouble, Me } from '../../accounts/test/fakes'

const server = vi.hoisted(() => ({ held: null as Promise<void> | null, pictures: 0, loses: 0 }))
vi.mock('../../accounts/src/api', async () => ({
  surely: (ask: () => Promise<unknown>) => ask().catch(ask),
  account: (await import('../../accounts/test/fakes')).accountDouble(),
  request: (path: string, { method, token, body }: { method: string; token: Me; body: Record<string, unknown> }) =>
    token.ask(async () => {
      if (path === '/v2/me/avatar') return { profile: { avatar: method === 'PUT' ? body : null } }
      await server.held
      if (server.loses-- > 0) throw new TypeError('Failed to fetch')
      return path === '/v2/me/profile' ? { profile: body } : body
    }),
  api: {
    putBlob: () => {
      server.pictures++
      return server.held
    },
  },
  faceMaking: () =>
    Promise.resolve({
      faceFrom: (one: string) => {
        const encoded = { type: 'image/webp', bytes: new TextEncoder().encode(one).buffer }
        return Promise.resolve({ s: encoded, l: encoded })
      },
    }),
}))
const { changeProfile, nameIn, removeFace, wearFace } = await import('./api')
const { sha256 } = await import('../../platform/src/api')
const account = (await import('../../accounts/src/api')).account as unknown as AccountDouble
function hold(): () => void {
  let free: () => void = () => undefined
  server.held = new Promise((resolve) => (free = resolve))
  return free
}
beforeEach(() => {
  server.held = null
  server.loses = 0
  account.signInAs('a')
})
describe('what this account says of itself', () => {
  test('is worn the moment the account takes it', async () => {
    await changeProfile({ bio: 'Writes things' })
    expect(account.user?.bio).toBe('Writes things')
  })
  test('is asked for once more when the answer was lost (lxorb/orden-issues#3004)', async () => {
    server.loses = 1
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
      const sent = server.pictures
      const wearing = wear(one)
      await vi.waitFor(() => expect(server.pictures).toBe(sent + 2))
      server.held = null
      return () => (free(), wearing)
    }
    const first = await slow('first')
    await wear('second')
    await first()
    const second = await sha256('second')
    expect(account.user?.avatar).toEqual({ s: second, l: second })
    const third = await slow('third')
    await removeFace()
    await third()
    expect(account.user?.avatar).toBeNull()
  })
})
