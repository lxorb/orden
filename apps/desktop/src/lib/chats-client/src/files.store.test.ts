import { beforeEach, expect, test, vi } from 'vitest'

const server = vi.hoisted(() => ({ answers: [] as (Blob | null)[], asked: 0 }))
vi.mock('../../platform/src/tauri', () => ({
  invoke: () => Promise.resolve(),
}))
vi.mock('./http', () => ({
  fileOf: () => {
    server.asked++
    return Promise.resolve(server.answers.shift() ?? null)
  },
}))
const { chats } = await import('./store.svelte')
const { account } = await import('../../accounts/src/account.svelte')
beforeEach(async () => {
  await chats.forget()
  server.answers = []
  server.asked = 0
})
test('a file the server does not know yet is asked again, a post naming it before it lands, and one that landed is not', async () => {
  server.answers = [null, new Blob(['x'])]
  expect(await chats.files.of('c1', 'h1').came()).toBeNull()
  const url = await chats.files.of('c1', 'h1').came()
  expect(url).toMatch(/^blob:/)
  expect(await chats.files.of('c1', 'h1').came()).toBe(url)
  expect(server.asked).toBe(2)
})
test("a reader who just signed in is never handed the last one's address", async () => {
  server.answers = [new Blob(['guest']), new Blob(['user'])]
  account.token = 'guest-session'
  account.heardGuest({ id: 'g1', name: 'Wren' })
  const before = await chats.files.of('c6', 'h1').came()
  account.user = { id: 'u1' } as typeof account.user
  const after = await chats.files.of('c6', 'h1').came()
  expect(after).not.toBe(before)
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await chats.start('user:u1')
  await Promise.resolve()
  expect(revoke).toHaveBeenCalledWith(before)
  expect(revoke).not.toHaveBeenCalledWith(after)
  revoke.mockRestore()
  account.user = null
})
test('signing out lets go of the files it drew, and asks for them again', async () => {
  server.answers = [new Blob(['a']), new Blob(['b'])]
  const url = await chats.files.of('c4', 'h1').came()
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await chats.forget()
  expect(revoke).toHaveBeenCalledWith(url)
  expect(await chats.files.of('c4', 'h1').came()).not.toBe(url)
})
