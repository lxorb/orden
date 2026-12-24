import '../../sync-ports'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { expect, test, vi } from 'vitest'
import { type FreshDevice, freshDevice, restarted } from '../test/sim-device'
import type { MemoryDisk } from './memory-disk'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): { path: string }[] => [] }))
vi.mock('../../crate/src/api', () => ({ scanSpace: () => Promise.resolve(at.list()) }))
const { scanned, watchFolders } = await import('./watching')
type How = Parameters<typeof watchFolders>[0]
const [ROOT, PLAN] = ['/fresh/here', '/fresh/here/Plan.md']
async function synced() {
  const account = new ReferenceAccount(new Clock(), [])
  const here = await freshDevice(account, 'here', { 'Plan.md': 'words', 'New.md': 'new' })
  const there = await freshDevice(account, 'there')
  const { disk } = here
  at.list = () => [...disk.files].map(([path, text]) => ({ path, dir: false, mtime: hash32(text), size: text.length }))
  for (const one of [here, there, here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { account, here, there, disk }
}
async function told(change: (there: FreshDevice, disk: MemoryDisk) => Promise<void>, reads: boolean) {
  const { account, here, there, disk } = await synced()
  let tell: (news: object) => void = () => undefined
  const how = { engine: here.engine, ready: () => true, changed: () => undefined, tell: vi.fn() }
  const hear: How['hear'] = (heard) => {
    tell = heard as typeof tell
    return Promise.resolve(() => undefined)
  }
  await watchFolders({ ...how, hear })
  await scanned(how, ROOT)
  await change(there, disk)
  await here.engine.pass('sim')
  const look = vi.spyOn(disk, 'look')
  if (!reads) look.mockResolvedValue({ kind: 'unread' })
  const event = at.list().find((one) => one.path === PLAN)
  tell({ root: ROOT, changes: [{ ...event, kind: 'modified', id: null }], scan: false, gone: false })
  const heard = expect.objectContaining({ changes: [expect.objectContaining({ path: PLAN })] })
  await vi.waitFor(() => expect(how.tell).toHaveBeenCalledWith(heard))
  look.mockRestore()
  const engine = await restarted(here, here.engine)
  const again = vi.spyOn(disk, 'look')
  await scanned({ ...how, engine }, ROOT)
  const looked = again.mock.calls.length
  await engine.pass('sim')
  return { looked, words: Object.values((await account.view()).texts) }
}
test('a note another device changed is read when the watcher tells of it, and not again at the next start (lxorb/orden-issues#2810)', async () => {
  const { looked, words } = await told(async (there) => {
    await there.disk.typed('/fresh/there/Plan.md', 'other words')
    await there.engine.foreign('/fresh/there/Plan.md')
    await there.engine.pass('sim')
  }, true)
  expect(looked).toBe(0)
  expect(words).toContain('other words')
})
test('a note another program changed, which could not be read when the watcher told of it, is read at the next start', async () => {
  const { words } = await told((_, disk) => disk.typed(PLAN, 'other words'), false)
  expect(words).toContain('other words')
})
test('a change told while an older read of the note is still under way is read at the next start', async () => {
  const { account, here, disk } = await synced()
  const world = here.engine.core.world as { digest: (text: string) => Promise<string> }
  const { digest } = world
  let end: () => void = () => undefined
  const ended = new Promise<void>((resolve) => (end = resolve))
  const digesting = vi.fn(async (text: string) => {
    await ended
    return digest(text)
  })
  world.digest = digesting
  const older = here.engine.foreign(PLAN)
  await vi.waitFor(() => expect(digesting).toHaveBeenCalled())
  await disk.typed(PLAN, 'other words')
  const look = vi.spyOn(disk, 'look').mockResolvedValue({ kind: 'unread' })
  const [stamp] = at.list().filter((one) => one.path === PLAN) as unknown as [{ mtime: number; size: number }]
  const newer = here.engine.foreign(PLAN, false, stamp)
  await vi.waitFor(() => expect(here.engine.core.stampWaiting.size).toBe(1))
  end()
  await Promise.all([older, newer])
  look.mockRestore()
  const engine = await restarted(here, here.engine)
  await scanned({ engine, ready: () => true, changed: () => undefined, tell: vi.fn() }, ROOT)
  await engine.pass('sim')
  expect(Object.values((await account.view()).texts)).toContain('other words')
})
