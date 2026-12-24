import '../../sync-ports'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { expect, test, vi } from 'vitest'
import { freshDevice, restarted } from '../test/sim-device'
import { firstPass } from './migrate'

const at = vi.hoisted(() => ({ list: (): { path: string }[] => [] }))
vi.mock('../../crate/src/api', async (original) => ({
  ...(await original<typeof import('../../crate/src/api')>()),
  scanSpace: () => Promise.resolve(at.list()),
}))
const { scanned, watchFolders } = await import('./watching')
type How = Parameters<typeof watchFolders>[0]
test('a note another device changed is read when the watcher tells of it, and not again at the next start (lxorb/orden-issues#2810)', async () => {
  const account = new ReferenceAccount(new Clock(), [])
  const here = await freshDevice(account, 'here', { 'Plan.md': 'words', 'New.md': 'new' })
  const there = await freshDevice(account, 'there')
  const { disk } = here
  const [root, path] = ['/fresh/here', '/fresh/here/Plan.md']
  at.list = () =>
    [...disk.files].map(([one, text]) => ({ path: one, dir: false, mtime: hash32(text), size: text.length }))
  for (const one of [here, there, here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  let tell: (news: object) => void = () => undefined
  const how = { engine: here.engine, ready: () => true, changed: () => undefined, tell: vi.fn() }
  const hear: How['hear'] = (heard) => {
    tell = heard as typeof tell
    return Promise.resolve(() => undefined)
  }
  await watchFolders({ ...how, hear })
  await scanned(how, root)
  await there.disk.typed('/fresh/there/Plan.md', 'other words')
  await there.engine.foreign('/fresh/there/Plan.md')
  for (const one of [there, here]) await one.engine.pass('sim')
  expect(disk.files.get(path)).toBe('other words')
  const look = vi.spyOn(disk, 'look')
  const event = at.list().find((one) => one.path === path)
  tell({ root, changes: [{ ...event, kind: 'modified', id: null }], scan: false, gone: false })
  const told = expect.objectContaining({ changes: [expect.objectContaining({ path })] })
  await vi.waitFor(() => expect(how.tell).toHaveBeenCalledWith(told))
  const engine = await restarted(here, here.engine)
  look.mockClear()
  await scanned({ ...how, engine }, root)
  expect(look).not.toHaveBeenCalled()
})
