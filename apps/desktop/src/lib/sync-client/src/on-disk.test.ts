import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { firstPass } from './migrate'

async function two() {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const network = { on: true, ops: true }
  const here = await freshDevice(account, 'here', {}, (route) =>
    network.on && (network.ops || route !== 'ops') ? undefined : null,
  )
  const there = await freshDevice(account, 'there')
  for (const one of [here, there]) {
    expect(await firstPass(one.engine.core, one.space(), null)).toBe(true)
    await one.engine.pass('sim')
  }
  return { account, network, here, there }
}
const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
async function move(device: FreshDevice, from: string, to: string) {
  const [was, now] = [full(device, from), full(device, to)]
  await device.engine.moving(was, now, () => device.disk.move(was, now))
}
async function mkdir(device: FreshDevice, path: string) {
  await device.disk.mkdir(full(device, path))
  await device.engine.created(full(device, path), true)
}
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
function onDisk(device: FreshDevice): string[] {
  const root = `${device.space().row.root}/`
  return [...device.disk.folders, ...device.disk.files.keys()]
    .filter((one) => one.startsWith(root))
    .map((one) => one.slice(root.length))
    .sort()
}
describe('the files on a device are what the app shows (lxorb/orden-issues#2043)', () => {
  test('a folder made here and joined to one this device has under another name leaves no second folder', async () => {
    const { account, network, here, there } = await two()
    network.ops = false
    await mkdir(here, 'Old')
    await mkdir(there, 'work')
    await passes(there, here)
    await move(there, 'work', 'Old')
    await move(there, 'Plan.md', 'Old/Plan.md')
    await passes(there)
    network.ops = true
    await passes(here, there)
    expect((await account.view()).entries.map((one) => one.name).sort()).toEqual(['Ideas.md', 'Old', 'Plan.md'])
    expect(onDisk(here)).toEqual(['Ideas.md', 'Old', 'Old/Plan.md'])
  })
  test('a note restored after its folder was renamed leaves no empty folder of the old name', async () => {
    const { here, there } = await two()
    await mkdir(here, 'Work')
    await move(here, 'Plan.md', 'Work/Plan.md')
    await passes(here, there)
    const at = full(here, 'Work/Plan.md')
    const words = await here.disk.read(at)
    await here.engine.removing(at, async () => {
      await here.disk.remove(at)
      return 'back'
    })
    await passes(here)
    await move(here, 'Work', 'Old')
    await passes(here)
    await here.disk.write(at, words ?? '')
    expect(await here.engine.restored(at, 'back')).toBe(true)
    await passes(here, there)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Ideas.md', 'Old', 'Old/Plan.md'])
  })
  test('a note named as a folder that must be made where the note is moves out of the way first', async () => {
    const { here, there } = await two()
    await mkdir(here, 'P')
    await passes(here, there)
    await move(there, 'Ideas.md', 'Old')
    await passes(there, here)
    await move(there, 'Old', 'P/Old')
    await mkdir(there, 'Box')
    await move(there, 'P', 'Box/P')
    await move(there, 'Box', 'Old')
    await passes(there, here)
    for (const one of [here, there]) expect(onDisk(one)).toEqual(['Old', 'Old/P', 'Old/P/Old', 'Plan.md'])
  })
})
