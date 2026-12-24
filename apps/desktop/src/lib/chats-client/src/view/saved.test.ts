// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../../test/storage'

const KEY = 'orden:chats-saved'
const held = new Map<string, string>()
vi.stubGlobal('localStorage', memoryStorage(held))
vi.mock('../../../accounts/src/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../accounts/src/client')>()),
  api: { signOut: () => Promise.resolve() },
}))
const one = (line: string, at: number) => ({ chat: 'c_1', message: `m${at}`, author: 'user:ana', line, at })
const before = one('Before', 0)
async function started() {
  vi.resetModules()
  const { account } = await import('../../../accounts/src/account.svelte')
  const { saved } = await import('./saved.svelte')
  const signIn = (id: string) => {
    held.set('orden:session', `token-${id}`)
    account.token = `token-${id}`
    account.user = { id, email: `${id}@example.com` } as never
  }
  const lines = () => saved.list.map(({ line }) => line)
  const save = (line: string, at: number) =>
    saved.toggle('c_1', { id: `m${at}`, author: 'user:ana', body: `${line}\nand more`, at } as never)
  return { account, signIn, lines, save }
}
beforeEach(() => held.clear())
test('a session that ends keeps one account’s saved messages from the next and gives them back; signing out drops them (lxorb/orden-issues#2526)', async () => {
  held.set(KEY, JSON.stringify([before]))
  const { account, signIn, lines, save } = await started()
  signIn('ada')
  save('Keep this', 1)
  await account.signOut('expired')
  expect(lines()).toEqual([])
  signIn('ben')
  expect(lines()).toEqual([])
  await account.signOut('expired')
  signIn('ada')
  expect(lines()).toEqual(['Keep this', 'Before'])
  await account.signOut()
  signIn('ada')
  expect(lines()).toEqual([])
  expect([...held].filter(([key]) => key.startsWith(KEY)).join()).not.toMatch(/Keep this|Before/)
})
test('what v0.23.4 saves after going back is there after the next update, beside what was saved before it (lxorb/orden-issues#2594)', async () => {
  held.set(KEY, JSON.stringify([before]))
  const updated = await started()
  updated.signIn('ada')
  updated.save('In the new', 1)
  const back = JSON.parse(held.get(KEY) ?? 'null') as unknown[]
  expect(back, 'the list as v0.23.4 reads it').toEqual([one('In the new', 1), before])
  held.set(KEY, JSON.stringify([one('In v0.23.4', 2), ...back]))
  const again = await started()
  again.signIn('ada')
  expect(again.lines()).toEqual(['In v0.23.4', 'In the new', 'Before'])
})
test('a window still on the account that left neither shows nor changes what the next account saves (lxorb/orden-issues#2594)', async () => {
  const { account, signIn, lines, save } = await started()
  signIn('ada')
  save('Of Ada', 1)
  held.set('orden:session', 'token-ben')
  held.set(`${KEY}:away`, JSON.stringify({ ada: [one('Of Ada', 1)] }))
  held.set(KEY, JSON.stringify([one('Of Ben', 2)]))
  for (const key of [KEY, `${KEY}:away`]) window.dispatchEvent(new StorageEvent('storage', { key }))
  expect(lines()).toEqual(['Of Ada'])
  save('Late', 3)
  await account.signOut('expired')
  expect(JSON.parse(held.get(KEY) ?? 'null')).toEqual([one('Of Ben', 2)])
  expect(JSON.parse(held.get(`${KEY}:away`) ?? 'null')).toEqual({ ada: [one('Late', 3), one('Of Ada', 1)] })
})
test('the lists by account that builds of unstable wrote are given to their accounts (lxorb/orden-issues#2594)', async () => {
  held.set(KEY, JSON.stringify({ by: { ada: [one('Of Ada', 1)], ben: [one('Of Ben', 2)] } }))
  const { account, signIn, lines } = await started()
  signIn('ada')
  expect(lines()).toEqual(['Of Ada'])
  await account.signOut('expired')
  signIn('ben')
  expect(lines()).toEqual(['Of Ben'])
})
