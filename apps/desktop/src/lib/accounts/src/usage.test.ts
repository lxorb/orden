import { beforeEach, expect, test, vi } from 'vitest'
import type { AccountDouble, Me } from '../test/fakes'

const server = vi.hoisted(() => ({
  used: 95,
  held: [] as (() => void)[],
  account: null as AccountDouble | null,
}))
vi.mock('./account.svelte', async () => ({
  account: (server.account = (await import('../test/fakes')).accountDouble()),
}))
vi.mock('./client', async (original) => ({
  ...(await original<object>()),
  api: {
    usage: (me: Me) =>
      me.ask(() => new Promise((done) => server.held.push(() => done({ used: server.used, limit: 100 })))),
  },
}))
const { readableSize, usage } = await import('./usage.svelte')
async function answered(asking: Promise<void>) {
  for (const one of server.held.splice(0)) one()
  await asking
}
beforeEach(() => usage.reset())
test('a size is said in the unit it fills, with a decimal only while it is small', () => {
  const said = [0, 999, 1024, 1024 * 15, 1024 * 1024 * 250, 1024 ** 3, 1024 ** 4].map(readableSize)
  expect(said).toEqual(['0 B', '999 B', '1.0 KB', '15 KB', '250 MB', '1.0 GB', '1024 GB'])
})
test('the warning shows from nine tenths, and again once more is used after it was dismissed', async () => {
  server.used = 89
  await answered(usage.refresh())
  expect(usage.warning).toBe(false)
  server.used = 95
  await answered(usage.refresh())
  expect(usage.warning).toBe(true)
  usage.dismissed = true
  await answered(usage.refresh())
  expect(usage.warning).toBe(false)
  server.used = 96
  await answered(usage.refresh())
  expect(usage.warning).toBe(true)
})
test('the warning shows when sync hears there is no room for a file, even dismissed before', () => {
  usage.dismissed = true
  usage.syncFull(true)
  expect(usage.warning).toBe(true)
  usage.dismissed = true
  usage.syncFull(true)
  expect(usage.warning).toBe(false)
  usage.syncFull(false)
  usage.dismissed = false
  expect(usage.warning).toBe(false)
})
test('numbers that arrive after another account signed in are dropped', async () => {
  const asking = usage.refresh()
  server.account?.signInAs('b')
  await answered(asking)
  expect([usage.used, usage.limit]).toEqual([0, 0])
})
