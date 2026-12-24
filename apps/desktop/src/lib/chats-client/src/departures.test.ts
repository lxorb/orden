import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const { Departures } = await import('./departures')
beforeEach(() => localStorage.clear())
function started(works = true) {
  const forget = vi.fn(() => (works ? Promise.resolve() : Promise.reject(new Error('disk busy'))))
  return { forget, departures: new Departures(forget) }
}

test('what a sign-out could not forget is forgotten by the next start, once, and all of a deleted account (lxorb/orden-issues#2970)', async () => {
  const first = started(false)
  await first.departures.arrives('ana', true)
  await first.departures.arrives('g1', false)
  first.departures.leaves('g1', true)
  await first.departures.settle()
  const next = started()
  await next.departures.settle()
  await next.departures.settle()
  expect(next.forget.mock.calls).toEqual([
    ['ana', true, false],
    ['g1', false, true],
  ])
})
test('an account whose sign-out nothing here heard is forgotten once nobody is signed in, and one that is back stays', async () => {
  await started().departures.arrives('ana', true)
  const next = started()
  await next.departures.settle()
  expect(next.forget).not.toHaveBeenCalled()
  const back = started(false)
  back.departures.onlyHere(null)
  await back.departures.settle()
  await back.departures.arrives('ana', true)
  await next.departures.settle()
  expect(next.forget).not.toHaveBeenCalled()
  next.departures.onlyHere(null)
  await next.departures.settle()
  expect(next.forget.mock.calls).toEqual([['ana', true, false]])
})
