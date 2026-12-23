import { SvelteSet } from 'svelte/reactivity'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { until } from './api'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
test('what is waited for is heard as it comes, without a clock', async () => {
  const here = new SvelteSet<string>()
  const came = until(() => here.has('chat'), Infinity)
  await Promise.resolve()
  here.add('other')
  here.add('chat')
  expect(await came).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})
test('what does not come is given up on in time', async () => {
  const gone = until(() => false, 100)
  await elapse(100)
  expect(await gone).toBe(false)
})
