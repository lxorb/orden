import { describe, test } from 'vitest'
import { walked } from './activity-walk'

const from = Number(process.env.SIM_FROM ?? 1)
const many = Number(process.env.SIM_SEEDS ?? 2000)
describe('timers on two devices', () => {
  test.each([
    [40, many],
    [150, many / 10],
  ])('walk of %i steps', async (steps, seeds) => {
    for (let seed = from; seed < from + seeds; seed += 1) await walked(seed, steps)
  })
})
