import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { freshDevice } from '../test/sim-device'

const MINE = 'The train to the coast left while everybody on this side was asleep.\n'
const THEIRS = 'Budget was cut in half and nobody at the long table objected.\n'
test('a conflict shows what each side wrote, not the two run together', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const one = await freshDevice(account, 'one')
  const two = await freshDevice(account, 'two')
  for (const { engine } of [one, two]) {
    await engine.pass('sim')
    await engine.core.commit(engine.core.firstDone('sim'))
  }
  for (const [device, words] of [
    [one, THEIRS],
    [two, MINE],
  ] as const) {
    const path = `/fresh/${device.world.name}/Plan.md`
    await device.disk.typed(path, words)
    await device.engine.foreign(path)
  }
  await one.engine.pass('sim')
  await two.engine.pass('sim')
  const [held] = two.engine.held.notes
  expect(held?.mine.excerpt.text).toBe(MINE.trim())
  expect(held?.theirs.excerpt.text).toBe(THEIRS.trim())
})
