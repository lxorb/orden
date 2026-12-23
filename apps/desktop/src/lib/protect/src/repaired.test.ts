import { expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { server } from '../test/server'

vi.mock('../../accounts/src/api', async () => (await import('../test/server')).accounts)
const { protection } = await import('./protection.svelte')
const { pulled } = await import('./synced')
const ROOT = '/space'
test('a space paired again under a new account space keeps its locks, here and there', async () => {
  await pulled('token' as never, 'u1', [{ root: ROOT, spaceId: 's1' }])
  await settle()
  protection.set(ROOT, `${ROOT}/Diary.md`, 'password')
  await settle()
  expect(server.spaces.s1).toEqual({ 'Diary.md': 'password' })
  await pulled('token' as never, 'u1', [{ root: ROOT, spaceId: 's1' }])
  await settle()
  expect(protection.locked(`${ROOT}/Diary.md`)).toBe(true)
  server.remote = 's2'
  await pulled('token' as never, 'u1', [{ root: ROOT, spaceId: 's2' }])
  await settle()
  expect(protection.ways(ROOT)).toEqual({ 'Diary.md': 'password' })
  expect(protection.agentsMay(`${ROOT}/Diary.md`)).toBe(false)
  expect(server.spaces.s2).toEqual({ 'Diary.md': 'password' })
})
