import { afterEach, describe, expect, test } from 'vitest'
import { CALM, crowded, failedSeeds, type Options, roads, simulate } from '@orden/sync-core/sim'
import { WorkerAccount } from './sync2-account'

type Devices = Options['device']
async function devices(kind: 'engineDevice' | 'skewedDevice'): Promise<Devices> {
  const path = new URL('../../../apps/desktop/src/lib/sync-client/test/sim-device.ts', import.meta.url).href
  return ((await import(/* @vite-ignore */ path)) as Record<typeof kind, Devices>)[kind]
}
let made: WorkerAccount[] = []
function closeAll() {
  for (const one of made) one.close()
  made = []
}
afterEach(closeAll)
const account: NonNullable<Options['account']> = (_clock, seeded) => {
  const one = new WorkerAccount(seeded)
  made.push(one)
  return one
}
describe('the engine against the Worker', () => {
  roads(async (script) =>
    simulate({ seed: 7, devices: 2, faults: CALM, script, account, device: await devices('engineDevice') }),
  )
})
test.each([
  ['random walks', 25, {}],
  ['rows arranged at random', 10, { devices: 4, steps: 60, mix: 'order' }],
] as const)(
  '%s, %i seeds of the engine against the Worker, hold every check',
  async (_, seeds, more) => {
    const device = await devices('skewedDevice')
    const failed = await failedSeeds(1, seeds, async (seed) => {
      const report = await simulate({ seed, ...more, account, device })
      closeAll()
      return report
    })
    expect(failed).toEqual([])
  },
  300_000,
)
test.each([
  ['words', 47],
  ['words', 91],
  ['words', 102],
  ['words', 108],
  ['tree', 140],
] as const)(
  'the engine against the Worker holds every check in the %s walk of seed %i',
  async (mix, seed) => {
    const options = mix === 'tree' ? crowded(seed, mix) : { seed }
    expect((await simulate({ ...options, account, device: await devices('engineDevice') })).failures).toEqual([])
  },
  120_000,
)
