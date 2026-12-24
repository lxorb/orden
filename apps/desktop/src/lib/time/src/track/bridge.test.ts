import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { time } from '../api'
import { trackAsks, trackSeen, watchTrack } from './bridge.svelte'

const WORK = { id: 'work', name: 'Work', archived: false }
const UNI = { id: 'uni', name: 'Uni', archived: false }
const OLD = { id: 'old', name: 'Old', archived: true }
const hex = (id: string) => (id === 'work' ? '#1B6ED3' : id === 'uni' ? 'var(--muted)' : '#0d7d73')
describe('what Orden Track tells the phone about its timer', () => {
  test('is the running activity with its start, the live activities in the order the user gave them, and the last one used', () => {
    expect(trackSeen({ activity: 'uni', start: 1_000 }, [WORK, OLD, UNI], 'uni', hex)).toEqual({
      running: { id: 'uni', name: 'Uni', color: '#808080', since: 1_000 },
      activities: [
        { id: 'work', name: 'Work', color: '#1b6ed3' },
        { id: 'uni', name: 'Uni', color: '#808080' },
      ],
      last: 'uni',
    })
  })
  test('says nothing runs for no span or for a span with no activity, and lists at most eight', () => {
    const many = Array.from({ length: 12 }, (_, at) => ({
      id: `a${String(at)}`,
      name: `A${String(at)}`,
      archived: false,
    }))
    const seen = trackSeen({ activity: null, start: 5 }, many, 'a3', hex)
    expect(seen.running).toBe(null)
    expect(seen.activities.map((one) => one.id)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7'])
    expect(trackSeen(null, [], null, hex)).toEqual({ running: null, activities: [], last: '' })
  })
  test('keeps the last one used among the eight, so the toggle can start it again', () => {
    const many = Array.from({ length: 12 }, (_, at) => ({
      id: `a${String(at)}`,
      name: `A${String(at)}`,
      archived: false,
    }))
    const seen = trackSeen(null, many, 'a10', hex)
    expect(seen.activities.map((one) => one.id)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a10'])
    expect(seen.last).toBe('a10')
    expect(trackSeen(null, [WORK, OLD], 'old', hex).last).toBe('')
  })
})
describe('what the phone asked of the timer while the page was away', () => {
  test('is read in the order it was pressed, and anything else is left out', () => {
    const json = JSON.stringify([
      { do: 'start', id: 'work', at: 300 },
      { do: 'stop', at: 200 },
      { do: 'start', at: 400 },
      { do: 'dance', at: 500 },
      { do: 'stop', at: 'soon' },
      null,
    ])
    expect(trackAsks(json)).toEqual([
      { do: 'stop', at: 200 },
      { do: 'start', id: 'work', at: 300 },
    ])
    expect(trackAsks('')).toEqual([])
    expect(trackAsks('{"do":"stop"}')).toEqual([])
  })
})

const M = 60_000
interface Press {
  do: string
  id?: string
  at: number
}
const page = globalThis as unknown as Record<'__ordenFrame', (word: string) => void> &
  Record<'__ordenTrack', () => void>
let held: Press[] = []
let taken: Press[] = []
let forgets = false
let stop: () => void = () => undefined
let owners = 0
beforeEach(async () => {
  held = taken = []
  forgets = false
  vi.stubGlobal('window', globalThis)
  vi.stubGlobal('document', new EventTarget())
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
  time.stop(40 * M)
  await pressed(start, end, { do: 'start', id: work, at: 25 * M })
  expect(spans()).toEqual([
    [10 * M, 15 * M],
    [30 * M, 40 * M],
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
