import { expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/disk'

const old = JSON.stringify([{ chat: 'c_1', message: 'm0', author: 'user:ana', line: 'Older', at: 0 }])
const held = new Map([['orden:chats-saved', old]])
vi.stubGlobal('localStorage', memoryStorage(held))
vi.mock('../../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../accounts/src/client')>()),
  api: { signOut: () => Promise.resolve() },
}))
const { account } = await import('../../../accounts/src/account.svelte')
const { saved } = await import('./saved.svelte')
const signIn = (id: string) => {
  account.token = `token-${id}`
  account.user = { id, email: `${id}@example.com` } as never
}
test('a session that ends keeps one account’s saved messages from the next and gives them back; signing out drops them (lxorb/orden-issues#2526)', async () => {
  signIn('ada')
  saved.toggle('c_1', { id: 'm1', author: 'user:ana', body: 'Keep this\nand more', at: 1 } as never)
  const lines = () => saved.list.map((one) => one.line)
  expect(lines()).toEqual(['Keep this', 'Older'])
  expect(held.get('orden:chats-saved'), 'as v0.23.4 reads it').toBe(old)
  await account.signOut('expired')
  expect(lines()).toEqual([])
  signIn('ben')
  expect(lines()).toEqual([])
  await account.signOut('expired')
  signIn('ada')
  expect(lines()).toEqual(['Keep this', 'Older'])
  await account.signOut()
  signIn('ada')
  expect(lines()).toEqual([])
  expect([...held].filter(([key]) => key.startsWith('orden:chats-saved')).join()).not.toMatch(/Keep this|Older/)
})
