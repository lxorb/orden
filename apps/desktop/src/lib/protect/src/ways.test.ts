import { expect, test } from 'vitest'
import { merged } from '../test/server'
import { type Held, met, sending, type Ways } from './ways'

const A = 'Diary.md'
interface Device {
  held: Held
  out: { sent?: Ways; base: Ways; answer?: Ways } | null
}
interface World {
  account: Ways
  devices: Device[]
  chosen: string
}
const held = (ways: Ways): Held => ({ ways, account: 'u1', there: { space: 's1', ways } })
const sync = (world: World): World => {
  const { devices } = world
  let { account } = world
  const next = devices.map((device) => {
    let mine = met(device.held, 's1', 'u1', account)
    const going = sending(mine, 's1', 'u1')
    if (going) {
      account = merged(account, going.body) as Ways
      mine = met(going.held, 's1', 'u1', account, going.body.protected)
    }
    return { held: mine, out: null }
  })
  return { ...world, account, devices: next }
}
function steps(world: World, choosing: readonly number[]): World[] {
  const out: World[] = []
  world.devices.forEach((device, at) => {
    const becomes = (next: Partial<Device>, more: Partial<World> = {}) =>
      out.push({
        ...world,
        ...more,
        devices: world.devices.map((one, i) => (i === at ? { ...one, ...next } : one)),
      })
    if (choosing.includes(at))
      for (const ways of [{}, { [A]: 'password' }, { [A]: 'device' }] as Ways[])
        becomes({ held: { ...device.held, ways } }, { chosen: JSON.stringify(ways) })
    const { out: going } = device
    if (!going) {
      becomes({ out: { base: {} } })
      const push = sending(device.held, 's1', 'u1')
      if (push) becomes({ held: push.held, out: { sent: push.body.protected, base: push.body.base } })
      return
    }
    becomes({ out: null })
    if (going.answer) becomes({ held: met(device.held, 's1', 'u1', going.answer, going.sent), out: null })
    else {
      const { sent, base } = going
      const account = sent ? (merged(world.account, { protected: sent, base }) as Ways) : world.account
      becomes({ out: { ...going, answer: account } }, { account })
    }
  })
  return out
}
function everyWorld(choosing: readonly number[], first: Ways): World[] {
  const start: World = {
    account: first,
    devices: [0, 1].map(() => ({ held: held(first), out: null })),
    chosen: JSON.stringify(first),
  }
  const seen = new Map([[JSON.stringify(start), start]])
  for (const world of seen.values())
    for (const next of steps(world, choosing)) {
      const name = JSON.stringify(next)
      if (!seen.has(name)) seen.set(name, next)
    }
  return [...seen.values()]
}
const settled = (world: World) => sync(sync(sync(world)))
test.each([{}, { [A]: 'password' }] as Ways[])(
  'what the reader last chose holds on both devices, whatever answers come late or never (%j)',
  (first) => {
    const worlds = everyWorld([0], first)
    expect(worlds.length).toBeGreaterThan(1000)
    for (const world of worlds) {
      expect(JSON.stringify(world.devices[0]?.held.ways)).toBe(world.chosen)
      const { account, devices } = settled(world)
      for (const ways of [account, ...devices.map((one) => one.held.ways)])
        expect(JSON.stringify(ways)).toBe(world.chosen)
    }
  },
)
test('two devices that choose at once end with the same locks', () => {
  for (const world of everyWorld([0, 1], {})) {
    const { account, devices } = settled(world)
    for (const one of devices) expect(one.held.ways).toEqual(account)
  }
})
