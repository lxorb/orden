import { describe, expect, test } from 'vitest'
import { type Crowd, crowded, failedSeeds, simulate } from '@orden/sync-core/sim'
import { skewedBrowser, skewedDevice } from '../sim-device'

const EXPECTED: Partial<Record<Crowd, Readonly<Record<string, RegExp>>>> = {
  bin: {
    'lxorb/orden-issues#2855': / was restored and is not there$/,
    'lxorb/orden-issues#2856': / has a file nobody knows at /,
    'lxorb/orden-issues#2861': / got the name .+ from nobody$/,
  },
}
export function walked(from: number, count: number, mix?: Crowd): Promise<string[]> {
  const expected = Object.values((mix && EXPECTED[mix]) ?? {})
  return failedSeeds(from, count, async (seed) => {
    const report = await simulate({
      ...(mix ? crowded(seed, mix) : { seed }),
      device: seed % 2 ? skewedDevice : skewedBrowser,
    })
    const known = report.failures.every((failure) => expected.some((says) => says.test(failure)))
    return known ? { ...report, failures: [] } : report
  })
}
const QUARTERS = 4
function crowdOf(said: string | undefined): Crowd | undefined {
  if (said === undefined || said === '' || said === 'words') return undefined
  if (said === 'tree' || said === 'order' || said === 'web' || said === 'bin') return said
  throw new Error(`SIM_MIX=${said}: words, tree, order, web or bin`)
}
export function quarter(index: number) {
  const mix = crowdOf(process.env.SIM_MIX)
  const seeds = Number(process.env.SIM_SEEDS ?? 10_000)
  const from = Number(process.env.SIM_FROM ?? 1)
  const size = Math.ceil(seeds / QUARTERS)
  const start = from + index * size
  const count = Math.max(0, Math.min(size, from + seeds - start))
  describe(`the engine walks${mix ? ` the ${mix}` : ''}`, () => {
    test(`seeds ${String(start)} to ${String(start + count - 1)}`, async () => {
      expect(await walked(start, count, mix)).toEqual([])
    }, 0)
  })
}
