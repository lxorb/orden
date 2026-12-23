import { expect, test } from 'vitest'
import type { Picture } from '../../../agent-protocol/src/api'
import { Watching } from './watching.svelte'

const shot = (png: string): Picture => ({ png, width: 1, height: 1 })
test('a failed look keeps the last picture and says it is stale', async () => {
  let fail = false
  const watching = new Watching(() => (fail ? Promise.reject(new Error('gone')) : Promise.resolve(shot('a'))))
  await watching.look()
  fail = true
  await watching.look()
  expect(watching.picture?.png).toBe('a')
  expect(watching.failed).toBe(true)
})
