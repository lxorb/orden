import '../../sync-ports'
import { expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { account } from '../../accounts/src/api'
import { workspace } from '../../workspace/src/api'
import { memoryStorage } from '../test/memory-storage'
import { freshDevice } from '../test/sim-device'
import { put, runner } from './api'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('BroadcastChannel', undefined)

test('a reconcile with the folder away keeps the words written here and not sent, and they reach the account (lxorb/orden-issues#2225)', async () => {
  const reference = new ReferenceAccount(new Clock(), SEEDED)
  const network = { on: true }
  const here = await freshDevice(reference, 'here', {}, () => (network.on ? undefined : null))
  const engine = here.engine
  const root = here.space().row.root
  await engine.pass('sim')
  await engine.core.commit([put('meta', { key: 'first:sim', value: 1 })])
  expect(await here.disk.read(`${root}/Plan.md`)).not.toBeNull()
  network.on = false
  const at = `${root}/Plan.md`
  await here.disk.write(at, `${(await here.disk.read(at)) ?? ''}\nmk77z not sent\n`)
  await engine.foreign(at)
  await engine.pass('sim')
  const there = { yes: true }
  Object.assign(engine.core.world, { there: () => Promise.resolve(there.yes) })
  there.yes = false
  for (const path of [...here.disk.files.keys()]) if (path.startsWith(`${root}/`)) await here.disk.remove(path)
  here.disk.folders.delete(root)
  Object.assign(workspace, { spaces: [] })
  Object.assign(account, { token: 'session', user: { id: 'u1', syncVersion: 2 } })
  const listing = vi.spyOn(account, 'loadSpaces').mockImplementation(() => {
    Object.assign(account, { spaces: [{ id: 'sim', name: 'here', role: 'owner' }] })
    return Promise.resolve()
  })
  const adopting = vi.spyOn(workspace, 'adoptSpace').mockResolvedValue(`${root} 2`)
  const open = runner as unknown as {
    current: unknown
    accountId: string | null
    reconcile(e: unknown): Promise<void>
  }
  open.current = engine
  open.accountId = 'u1'
  try {
    await open.reconcile(engine)
    expect(engine.core.spaces.get('sim')?.row.root).toBe(root)
    network.on = true
    let sent = ''
    for (let round = 0; round < 8 && !sent.includes('mk77z'); round += 1) {
      await engine.pass('sim')
      sent = (await reference.view()).texts.n1 ?? ''
    }
    expect(sent).toContain('mk77z')
  } finally {
    listing.mockRestore()
    adopting.mockRestore()
    open.current = null
    open.accountId = null
    Object.assign(account, { token: null, user: null, spaces: [] })
  }
})
