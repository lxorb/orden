import 'fake-indexeddb/auto'
import { actOf, doing, earlyOf, earlyOver } from '../src/early'
import type { FreshDevice } from './sim-device'

export const noneKept = (device: FreshDevice) => earlyOver([device.space().id])
export const keptOf = (device: FreshDevice) => () => earlyOf(device.space().id)
async function kept<T>({ engine, world, space }: FreshDevice, from: string, to: string | null, run: () => Promise<T>) {
  const { id, row } = space()
  if (engine.core.firsts.has(id)) return run()
  const kind = (await world.disk.folder?.(`${row.root}/${from}`)) ? 'folder' : 'file'
  return doing(id, row.root, await actOf(world, row.root, kind, from, to, () => null), run)
}
export async function removes(device: FreshDevice, path: string, run?: () => Promise<unknown>) {
  const at = `${device.space().row.root}/${path}`
  await device.engine.removing(at, () => kept(device, path, null, run ?? (() => device.disk.remove(at))))
  await device.engine.removed(at)
}
export async function moves(device: FreshDevice, path: string, to: string) {
  const { root } = device.space().row
  const out = to.startsWith('/')
  const [from, there] = [`${root}/${path}`, out ? to : `${root}/${to}`]
  await device.engine.moving(from, there, () =>
    kept(device, path, out ? null : to, () => device.disk.move(from, there)),
  )
  await device.engine.moved(from, there)
}
