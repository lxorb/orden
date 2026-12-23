import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server } from '../test/server'

vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
vi.mock('@orden/contracts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@orden/contracts')>()),
  syncStore: () => ({ remoteIdFor: () => 's1' }),
}))
const page = new EventTarget()
vi.stubGlobal('window', page)
const main = {
  ...(await import('./protection.svelte')),
  ...(await import('./synced')),
}
vi.resetModules()
const second = {
  ...(await import('./protection.svelte')),
  ...(await import('./synced')),
}
const ROOT = '/space'
const DIARY = `${ROOT}/Diary.md`
const PAIRS = [{ root: ROOT, spaceId: 's1' }]
const told = () => page.dispatchEvent(Object.assign(new Event('storage'), { key: main.STORAGE_KEY }))
test('a pull another window’s push overtook keeps the lock that push landed', async () => {
  expect(main.protection).not.toBe(second.protection)
  await main.pulled('token' as never, 'u1', PAIRS)
  await settle()
  server.holds.add('GET').add('PUT')
  const pulling = main.pulled('token' as never, 'u1', PAIRS)
  await settle()
  second.protection.set(ROOT, DIARY, 'password')
  told()
  await settle()
  server.puts[0]?.land()
  await settle()
  told()
  server.gets[0]?.()
  await pulling
  await settle()
  told()
  expect(main.protection.agentsMay(DIARY)).toBe(false)
  expect(second.protection.locked(DIARY)).toBe(true)
  expect(new main.Protection().ways(ROOT)).toEqual({ 'Diary.md': 'password' })
})
