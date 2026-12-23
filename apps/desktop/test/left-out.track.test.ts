import { iconChoosing, NO_TIME_PLACES, portProvided, providePort, timePlaces } from '@orden/contracts'
import { expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

vi.stubGlobal('localStorage', memoryStorage())
await import('../src/lib/sync-base-ports')
await import('../src/lib/no-workspace-ports')
const { timeOn } = await import('../src/lib/gates/src/api')
const { openTime } = await import('../src/lib/time/src/open')

test('Orden Track has the tracker on, sees no space, tab or site, and pairs no space', () => {
  expect(timeOn()).toBe(true)
  expect([portProvided('time.places'), portProvided('sync.pairing'), iconChoosing()]).toEqual([false, false, null])
  expect(timePlaces()).toBe(NO_TIME_PLACES)
})
test('it opens the tracker where its own shell says, and nowhere before the shell is there', () => {
  expect(openTime()).toBe(false)
  const shown: string[] = []
  const unbind = providePort('time.open', { show: (spec) => void shown.push(spec) })
  expect(openTime({ range: 'week', from: null, to: null, untracked: true, day: null, timeline: false })).toBe(true)
  unbind()
  expect(shown.map((one) => (JSON.parse(one) as { range: string }).range)).toEqual(['week'])
})
