import { describe, expect, test } from 'vitest'
import { failedSeeds } from './roads'
import { type Crowd, simulate } from './run'

const SEEDS = 200
const five = (seed: number, mix: Crowd) => ({ seed, devices: 5, steps: 80, mix })
describe('the tree, walked at random on five devices', () => {
  test.each(['tree', 'order', 'web'] as const)(
    'the %s converges with nothing duplicated, lost, cycled or out of place',
    async (mix) => {
      expect(await failedSeeds(1, SEEDS, (seed) => simulate(five(seed, mix)))).toEqual([])
    },
  )
})
