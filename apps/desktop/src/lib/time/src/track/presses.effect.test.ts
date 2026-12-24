import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { time } from '../time.svelte'
import { watchTrack } from './bridge.svelte'

const M = 60_000
interface Press {
  do: string
  id?: string
  at: number
}
const page = window as unknown as Record<'__ordenFrame', (word: string) => void> & Record<'__ordenTrack', () => void>
let held: Press[] = []
let taken: Press[] = []
let forgets = false
let stop: () => void = () => undefined
let owners = 0
beforeEach(async () => {
  held = taken = []
  forgets = false
  vi.stubGlobal('__ORDEN_SYSTEM__', {
    askForTheFrame: () => page.__ordenFrame('word'),
    trackState: () => undefined,
    trackAsked: () => JSON.stringify(held),
    trackTaken: (_: string, press: string) => {
      taken = [...taken, JSON.parse(press) as Press]
      if (!forgets) held = held.filter((one) => JSON.stringify(one) !== press)
    },
  })
  await time.opened({ owner: `presses-${String((owners += 1))}`, server: null, device: 'phone' })
  stop = watchTrack()
})
afterEach(() => {
  stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const spans = () => time.spans.map((one) => [one.start, one.end])
async function pressed(...presses: Press[]): Promise<void> {
  held = presses
  const named = taken.length + presses.length
  page.__ordenTrack()
  await vi.waitFor(() => expect(taken).toHaveLength(named))
}
test('a press on the timer counts from its moment, and one read again changes nothing (lxorb/orden-issues#3036)', async () => {
  const work = time.addActivity('Work').id
  const presses = [
    { do: 'start', id: work, at: 10 * M },
    { do: 'stop', at: 20 * M },
    { do: 'start', id: work, at: 30 * M },
  ]
  forgets = true
  await pressed(...presses)
  const once = [
    [10 * M, 20 * M],
    [30 * M, null],
  ]
  expect(spans()).toEqual(once)
  await pressed(...presses)
  expect(spans()).toEqual(once)
})
test('a press read again leaves what was done after it', async () => {
  const work = time.addActivity('Work').id
  const [start, end] = [
    { do: 'start', id: work, at: 10 * M },
    { do: 'stop', at: 20 * M },
  ]
  forgets = true
  await pressed(start)
  time.stop(15 * M)
  await pressed(start, end)
  expect(spans()).toEqual([[10 * M, 15 * M]])
  time.start(work, 30 * M)
  await pressed(start, end)
  expect(spans()).toEqual([
    [10 * M, 15 * M],
    [30 * M, null],
  ])
})
test('a press stays with the phone until it is on the disk, and those after it wait for it', async () => {
  const work = time.addActivity('Work').id
  await time.keeps(() => undefined)
  const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
    throw new DOMException('no room', 'QuotaExceededError')
  })
  const presses = [
    { do: 'start', id: work, at: 10 * M },
    { do: 'stop', at: 20 * M },
  ]
  held = presses
  page.__ordenTrack()
  await vi.waitFor(() => expect(put).toHaveBeenCalled())
  await time.keeps(() => undefined)
  expect([held, taken, spans()]).toEqual([presses, [], []])
  put.mockRestore()
  await pressed(...presses)
  expect([held, spans()]).toEqual([[], [[10 * M, 20 * M]]])
})
