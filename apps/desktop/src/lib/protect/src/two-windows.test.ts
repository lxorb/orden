import { beforeEach, expect, test, vi } from 'vitest'
import '../test/storage'

const page = new EventTarget()
vi.stubGlobal('window', page)
const { Protection, STORAGE_KEY } = await import('./protection.svelte')
const ROOT = '/space'
const DIARY = `${ROOT}/Diary.md`
const told = (key: string) => page.dispatchEvent(Object.assign(new Event('storage'), { key }))
beforeEach(() => localStorage.clear())
test('a lock set in another window shuts the note to agents here', () => {
  const main = new Protection()
  const second = new Protection()
  second.set(ROOT, DIARY, 'password')
  told(STORAGE_KEY)
  expect(main.agentsMay(DIARY)).toBe(false)
  expect(main.locked(DIARY)).toBe(true)
})
test('a lock changed here keeps the locks another window set before it was heard', () => {
  const main = new Protection()
  const second = new Protection()
  second.set(ROOT, DIARY, 'password')
  main.set(ROOT, `${ROOT}/Other.md`, 'device')
  expect(new Protection().ways(ROOT)).toEqual({ 'Diary.md': 'password', 'Other.md': 'device' })
})
test('a lock set in another window while a deleted note comes back is kept', async () => {
  const main = new Protection()
  main.set(ROOT, DIARY, 'password')
  await main.gone(DIARY, ROOT, 't1')
  const second = new Protection()
  const back = main.cameBack(DIARY, ROOT, 't1')
  second.set(ROOT, `${ROOT}/Other.md`, 'device')
  await back
  expect(new Protection().ways(ROOT)).toEqual({ 'Diary.md': 'password', 'Other.md': 'device' })
})
test('a password set for one account keeps the one another window set for another', () => {
  const hashed = (hash: string) => ({ n: 16, r: 1, p: 1, salt: 'c2FsdA==', hash })
  const main = new Protection(() => 'a')
  const second = new Protection(() => 'b')
  second.setPassword(hashed('c2Vjb25k'))
  main.setPassword(hashed('Zmlyc3Q='))
  expect(new Protection(() => 'b').password?.hash).toBe('c2Vjb25k')
  expect(new Protection(() => 'a').password?.hash).toBe('Zmlyc3Q=')
})
test('a lock taken off in another window is off here too', () => {
  const main = new Protection()
  main.set(ROOT, DIARY, 'password')
  const second = new Protection()
  second.set(ROOT, DIARY, null)
  told(STORAGE_KEY)
  expect(main.locked(DIARY)).toBe(false)
  main.set(ROOT, `${ROOT}/Other.md`, 'device')
  expect(new Protection().ways(ROOT)).toEqual({ 'Other.md': 'device' })
})
