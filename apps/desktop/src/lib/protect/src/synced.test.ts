import { beforeEach, describe, expect, test, vi } from 'vitest'
import '../test/storage'

const server = vi.hoisted(() => ({
  answer: undefined as object | undefined,
  sent: [] as { path: string; body: unknown }[],
}))
vi.mock('../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/client')>()),
  request: (path: string, options: { method?: string; body?: unknown } = {}) => {
    if (options.method === 'PUT') {
      server.sent.push({ path, body: options.body })
      return Promise.resolve({})
    }
    return server.answer === undefined ? Promise.reject(new Error('404 Not Found')) : Promise.resolve(server.answer)
  },
}))
const { Protection, protection } = await import('./protection.svelte')
const { pulled } = await import('./synced')
const { account } = await import('../../accounts/src/api')
const signedIn = (id: string) => (account.user = { id, email: `${id}@example.com`, name: null })
const ROOT = '/space'
const PAIRS = [{ root: ROOT, spaceId: 's1' }]
const HASH = { n: 16, r: 1, p: 1, salt: 'c2FsdA==', hash: 'aGFzaA==', at: Date.now() + 60_000 }
beforeEach(async () => {
  server.answer = undefined
  server.sent = []
  signedIn('u1')
  await protection.forget(ROOT)
})
describe('protection on the account', () => {
  test('from a service older than it is left as this machine has it', async () => {
    protection.set(ROOT, `${ROOT}/Diary`, 'password')
    await expect(pulled('token' as never, 'u1', PAIRS)).resolves.toBeUndefined()
    expect(protection.ways(ROOT)).toEqual({ Diary: 'password' })
  })
  test('is taken in, the password with it, so another device locks the same notes', async () => {
    server.answer = { password: HASH, spaces: { s1: { Diary: 'device', '': 'password' } } }
    await pulled('token' as never, 'u1', PAIRS)
    expect(protection.ways(ROOT)).toEqual({ Diary: 'device', '': 'password' })
    expect(protection.password?.hash).toBe('aGFzaA==')
    expect(protection.locked(`${ROOT}/Plans.md`)).toBe(true)
  })
  test('refuses one lock past the most, and drops none for an answer cut there', async () => {
    const most = Object.fromEntries(Array.from({ length: 2000 }, (_, at) => [`Note ${String(at)}.md`, 'password']))
    server.answer = { password: null, spaces: { s1: { 'Diary.md': 'password' } } }
    await pulled('token' as never, 'u1', PAIRS)
    server.answer = { password: null, spaces: { s1: most } }
    await pulled('token' as never, 'u1', PAIRS)
    expect(protection.ways(ROOT)).toEqual({ ...most, 'Diary.md': 'password' })
    expect(() => protection.set(ROOT, `${ROOT}/Late.md`, 'password')).toThrow('at most 2,000')
    expect(Object.keys(new Protection().ways(ROOT))).toHaveLength(2001)
  })
  test('never hands one account’s password to the next one signed in on the device', async () => {
    server.answer = { password: HASH, spaces: {} }
    await pulled('first' as never, 'u1', PAIRS)
    expect(protection.password?.hash).toBe('aGFzaA==')
    signedIn('u2')
    server.answer = { password: null, spaces: {} }
    await pulled('second' as never, 'u2', PAIRS)
    expect(protection.password).toBeNull()
    expect(server.sent.filter((one) => one.path === '/v1/protected/password')).toEqual([])
    const theirs = { ...HASH, salt: 'b3RoZXI=', hash: 'b3RoZXI=', at: 1 }
    server.answer = { password: theirs, spaces: {} }
    await pulled('second' as never, 'u2', PAIRS)
    expect(protection.password?.hash).toBe('b3RoZXI=')
    expect(server.sent).toEqual([])
    signedIn('u1')
    expect(protection.password?.hash).toBe('aGFzaA==')
  })
})
