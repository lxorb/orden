import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { firstPass } from './migrate'

const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
async function write(device: FreshDevice, path: string, words: string) {
  const at = full(device, path)
  await device.disk.typed(at, `${(await device.disk.read(at)) ?? ''}\n${words}\n`)
  await device.engine.foreign(at)
}
async function bin(device: FreshDevice, path: string) {
  const at = full(device, path)
  await device.engine.removing(at, async () => {
    await device.disk.remove(at)
    return path
  })
}
async function keptUnderATakenName() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const here = await freshDevice(account, 'here')
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
  await passes(here, there)
  await bin(there, 'Plan.md')
  const [was, now] = [full(there, 'Ideas.md'), full(there, 'Plan.md')]
  await there.engine.moving(was, now, () => there.disk.move(was, now))
  await write(there, 'Plan.md', 'mk66z from there')
  await passes(there)
  await write(here, 'Plan.md', 'mk77z not sent')
  await bin(here, 'Ideas.md')
  await here.engine.pass('sim')
  return { account, here, there }
}
describe('a deleted note the account keeps under a name still taken here (lxorb/orden-issues#2040)', () => {
  test('gets its file once the name is free', async () => {
    const { here, there } = await keptUnderATakenName()
    await passes(here, there)
    expect([...here.disk.files.values()].sort()).toEqual([...there.disk.files.values()].sort())
    expect([...here.disk.files.keys()]).toHaveLength(2)
  })
  test('restored, keeps what was written in it elsewhere', async () => {
    const { account, here, there } = await keptUnderATakenName()
    const back = full(here, 'Ideas.md')
    await here.disk.typed(back, SEEDED[1]?.text ?? '')
    expect(await here.engine.restored(back, 'Ideas.md')).toBe(true)
    await write(there, 'Plan.md', 'mk88z from there')
    await passes(there, here)
    expect((await account.view()).texts.n2).toContain('mk88z')
    expect([...here.disk.files.values()].sort()).toEqual([...there.disk.files.values()].sort())
  })
})
