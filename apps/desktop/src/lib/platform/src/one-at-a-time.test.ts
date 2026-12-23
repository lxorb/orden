import { expect, test } from 'vitest'
import { oneAtATime } from './api'

test('however often it is asked while it runs, it runs once more after that, and whoever asked waits for that run', async () => {
  const ends: (() => void)[] = []
  const run = oneAtATime(() => new Promise<void>((done) => ends.push(done)))
  let answered = false
  void run()
  void run()
  const asked = run().then(() => (answered = true))
  expect(ends).toHaveLength(1)
  ends[0]?.()
  await expect.poll(() => ends.length).toBe(2)
  expect(answered).toBe(false)
  ends[1]?.()
  await asked
  expect(ends).toHaveLength(2)
})
