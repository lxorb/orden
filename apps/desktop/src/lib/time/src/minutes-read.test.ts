import { expect, test } from 'vitest'
import type { Minute } from './minutes'
import { MinutesRead } from './minutes-read'

test('minutes that cannot be read are asked for again, and are not kept as none', async () => {
  let refused = true
  const list: Minute[] = []
  const read = new MinutesRead({
    minutes: () => (refused ? Promise.reject(new Error('locked')) : Promise.resolve(list)),
  })
  await expect(read.read(0, 1)).rejects.toThrow('locked')
  expect(read.of(0, 1)).toBeNull()
  refused = false
  expect(await read.read(0, 1)).toBe(list)
})
