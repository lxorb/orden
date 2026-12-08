import { beforeEach, expect, test, vi } from 'vitest'

const server = vi.hoisted(() => ({ answers: [] as (Blob | null)[], asked: 0 }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isNative: false,
  isDesktop: false,
  invoke: () => Promise.resolve(),
}))
vi.mock('./http', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./http')>()),
  fileOf: () => {
    server.asked++
    return Promise.resolve(server.answers.shift() ?? null)
  },
  putBlob: () => Promise.resolve(true),
}))
const { chats } = await import('./store.svelte')
const { account } = await import('../../accounts/src/account.svelte')
beforeEach(async () => {
  await chats.forget()
  server.answers = []
  server.asked = 0
})
test('a failed fetch is not kept, a landed one is', async () => {
  server.answers = [null, new Blob(['x'])]
  expect(await chats.fileUrl('c1', 'h1')).toBeNull()
  const url = await chats.fileUrl('c1', 'h1')
  expect(url).toMatch(/^blob:/)
  expect(await chats.fileUrl('c1', 'h1')).toBe(url)
  expect(server.asked).toBe(2)
})
test('signing out forgets the addresses', async () => {
  server.answers = [new Blob(['a']), new Blob(['b'])]
  const first = await chats.fileUrl('c2', 'h1')
  await chats.forget()
  const second = await chats.fileUrl('c2', 'h1')
  expect(second).not.toBe(first)
  expect(server.asked).toBe(2)
})
test('a file the server does not know yet is asked again: a post names it before it lands', async () => {
  server.answers = [null, new Blob(['x'])]
  expect(await chats.fileUrl('c3', 'h1')).toBeNull()
  expect(await chats.fileUrl('c3', 'h1')).toMatch(/^blob:/)
  expect(server.asked).toBe(2)
})
test("a reader who just signed in is never handed the last one's address", async () => {
  server.answers = [new Blob(['guest']), new Blob(['user'])]
  account.guest = { id: 'g1' } as typeof account.guest
  const before = await chats.fileUrl('c6', 'h1')
  account.guest = null
  account.user = { id: 'u1' } as typeof account.user
  const after = await chats.fileUrl('c6', 'h1')
  expect(after).not.toBe(before)
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await chats.start('user:u1')
  await Promise.resolve()
  expect(revoke).toHaveBeenCalledWith(before)
  expect(revoke).not.toHaveBeenCalledWith(after)
  revoke.mockRestore()
  account.user = null
})
test('signing out lets go of the files it drew', async () => {
  server.answers = [new Blob(['a'])]
  const url = await chats.fileUrl('c4', 'h1')
  const revoke = vi.spyOn(URL, 'revokeObjectURL')
  await chats.forget()
  expect(revoke).toHaveBeenCalledWith(url)
})
test('letting go of the addresses is told, so a view asks again', async () => {
  const was = chats.fileEpoch
  await chats.forget()
  expect(chats.fileEpoch).toBeGreaterThan(was)
})
test('a file put up keeps no copy of its bytes here: one taken off the composer is not held (review of #990, L1)', async () => {
  server.answers = [new Blob(['x'])]
  const hash = await chats.upload(new TextEncoder().encode('a video dropped by mistake'))
  expect(await chats.fileUrl('c7', hash ?? '')).toMatch(/^blob:/)
  expect(server.asked).toBe(1)
})
