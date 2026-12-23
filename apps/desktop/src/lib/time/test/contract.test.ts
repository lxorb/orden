import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  mergeBlocks,
  moveBlock,
  placeBlock,
  removeBlock,
  resizeBlock,
  rangeTotals,
  setActivity,
  splitBlock,
  notSet,
  takesTime,
  type Write,
} from '../src/schedule'
import type { TimeDisk } from '../src/disk'
import { linearly } from '../../../../../../scripts/growth'
import { memoryDisk as memory } from '../src/fake-server'
import type { Span } from '../src/records'
import { TimeStore } from '../src/store.svelte'

const M = 60_000
const H = 60 * M
const block = (
  id: string,
  start: number,
  end: number | null,
  activity: string | null = id,
  change: Partial<Span> = {},
): Span => ({
  id,
  start,
  end,
  activity,
  tags: [],
  note: '',
  source: end === null ? 'timer' : 'manual',
  place: null,
  label: null,
  device: null,
  ...change,
})
function applied(spans: readonly Span[], writes: readonly Write[]): Span[] {
  let out = [...spans]
  for (const one of writes) {
    if (one.kind === 'add') out.push(one.span)
    else if (one.kind === 'remove') out = out.filter((span) => span.id !== one.id)
    else out = out.map((span) => (span.id === one.id ? { ...span, ...one.change } : span))
  }
  return out.sort((one, other) => one.start - other.start)
}
const laid = (spans: readonly Span[]) =>
  spans.filter((one) => one.source !== 'app').map((one) => [one.activity, one.start, one.end])
describe('the schedule, one track of blocks a person edits after the fact', () => {
  const day = [
    block('work', 9 * H, 12 * H),
    block('uni', 13 * H, 15 * H),
    block('app', 9 * H, 15 * H, null, { source: 'app', place: 'x' }),
  ]
  const now = 16 * H
  test('a block placed over others trims them, splits the one it lands inside, and takes the place of the ones it covers', () => {
    const placed = applied(day, placeBlock(day, 10 * H, 11 * H, 'eat', now))
    expect(placed.find((one) => one.id === 'app')).toEqual(day[2])
    expect(laid(placed)).toEqual([
      ['work', 9 * H, 10 * H],
      ['eat', 10 * H, 11 * H],
      ['work', 11 * H, 12 * H],
      ['uni', 13 * H, 15 * H],
    ])
    expect(laid(applied(day, placeBlock(day, 11 * H, 14 * H, 'eat', now)))).toEqual([
      ['work', 9 * H, 11 * H],
      ['eat', 11 * H, 14 * H],
      ['uni', 14 * H, 15 * H],
    ])
    expect(laid(applied(day, placeBlock(day, 8 * H, 16 * H, 'eat', now)))).toEqual([['eat', 8 * H, 16 * H]])
    expect(placeBlock(day, 10 * H, 10 * H, 'eat', now)).toEqual([])
  })
  test('a block moved keeps its length and overwrites where it lands; resized, it overwrites what it grows over', () => {
    expect(laid(applied(day, moveBlock(day, 'uni', 11 * H, now)))).toEqual([
      ['work', 9 * H, 11 * H],
      ['uni', 11 * H, 13 * H],
    ])
    expect(laid(applied(day, resizeBlock(day, 'uni', 11 * H, 15 * H, now)))).toEqual([
      ['work', 9 * H, 11 * H],
      ['uni', 11 * H, 15 * H],
    ])
    expect(resizeBlock(day, 'uni', 15 * H, 13 * H, now)).toEqual([])
  })
  test('a block changes its activity or goes, and what was recorded on its own is never edited', () => {
    expect(laid(applied(day, setActivity(day, 'work', 'uni')))[0]).toEqual(['uni', 9 * H, 12 * H])
    expect(laid(applied(day, removeBlock(day, 'work')))).toEqual([['uni', 13 * H, 15 * H]])
    expect(setActivity(day, 'app', 'uni')).toEqual([])
    expect(removeBlock(day, 'app')).toEqual([])
    expect(moveBlock(day, 'app', 0, now)).toEqual([])
  })
  test('the running timer counts up to now: its end cannot be moved, and a block over it splits it, stops it or replaces it', () => {
    const running = [block('work', 9 * H, null)]
    expect(moveBlock(running, 'work', 8 * H, now)).toEqual([])
    expect(laid(applied(running, resizeBlock(running, 'work', 8 * H, 20 * H, now)))).toEqual([['work', 8 * H, null]])
    const inside = applied(running, placeBlock(running, 10 * H, 11 * H, 'eat', now))
    expect(laid(inside)).toEqual([
      ['work', 9 * H, 10 * H],
      ['eat', 10 * H, 11 * H],
      ['work', 11 * H, null],
    ])
    expect(inside.find((one) => one.end === null)?.id).toBe('work')
    expect(laid(applied(running, placeBlock(running, 15 * H, 17 * H, 'eat', now)))).toEqual([
      ['work', 9 * H, 15 * H],
      ['eat', 15 * H, 17 * H],
    ])
    expect(laid(applied(running, placeBlock(running, 8 * H, now, 'eat', now)))).toEqual([['eat', 8 * H, now]])
  })
})
describe('the day in numbers, for the pie', () => {
  const day = new Date(2026, 10, 19).getTime()
  const next = new Date(2026, 10, 20).getTime()
  test('each activity once, the running timer up to now, and nothing from the day before or the automatic rows', () => {
    const spans = [
      block('sleep', day - 2 * H, day + H),
      block('work', day + 9 * H, day + 12 * H),
      block('uni', day + 11 * H, day + 13 * H),
      block('lost', day + 14 * H, day + 15 * H, null),
      block('app', day, day + 20 * H, 'work', { source: 'app', place: 'x' }),
      block('running', day + 16 * H, null, 'work'),
    ]
    const totals = rangeTotals(spans, [], day, next, day + 17 * H, { untracked: true })
    expect(totals.slices).toEqual([
      { activity: 'work', ms: 3 * H },
      { activity: 'uni', ms: 2 * H },
      { activity: 'sleep', ms: H },
      { activity: null, ms: H },
    ])
    expect(totals.ms).toBe(7 * H)
  })
  test('a block across midnight counts in each day for its part', () => {
    const spans = [block('night', next - H, next + 2 * H)]
    const night = (from: number, to: number) =>
      rangeTotals(spans, [], from, to, next + 5 * H, { untracked: false }).slices
    expect(night(day, next)).toEqual([{ activity: 'night', ms: H }])
    expect(night(next, next + 24 * H)).toEqual([{ activity: 'night', ms: 2 * H }])
  })
})
test('the time of a range is counted in time that grows with its blocks', () => {
  const blocks = (count: number) =>
    Array.from({ length: count }, (_, at) => block(`b${at}`, at * H, (at + 1.5) * H, `a${at % 7}`))
  const { ms } = linearly(
    (count) => rangeTotals(blocks(count), [], 0, count * H, count * H, { untracked: false }),
    16_000,
  )
  expect(ms % H).toBe(0)
})
test('an edit over recorded time takes some of it, and one that only adds or moves into free time takes nothing', () => {
  const spans = [block('a', 9 * H, 10 * H), block('b', 11 * H, 12 * H)]
  const takes = (writes: Write[]) => takesTime(spans, writes, 16 * H)
  expect(takes(moveBlock(spans, 'a', 11 * H, 16 * H))).toBe(true)
  expect(takes(placeBlock(spans, 11.25 * H, 11.5 * H, null, 16 * H))).toBe(true)
  expect(takes(moveBlock(spans, 'a', 13 * H, 16 * H))).toBe(false)
  expect(takes(placeBlock(spans, 14 * H, 15 * H, null, 16 * H))).toBe(false)
  expect(takes(setActivity(spans, 'a', null))).toBe(false)
})
describe('a change the disk refuses', () => {
  const NOT_KEPT = 'Time records were not kept.'
  const said: string[] = []
  let unhear: (() => void) | undefined
  beforeEach(() => {
    said.length = 0
    unhear = providePort('shell.notice', { say: (words) => said.push(words) })
  })
  afterEach(() => unhear?.())
  const refusing = (disk: TimeDisk) => vi.spyOn(disk, 'put').mockRejectedValue(new Error('disk full'))
  const at = { owner: null, server: null, device: 'here' }
  async function opened(disk: TimeDisk) {
    const store = new TimeStore(() => Promise.resolve(disk))
    await store.opened(at)
    return store
  }
  test('is told, and Track shows what the disk holds, whichever change it was', async () => {
    const disk = memory('refused')
    const store = await opened(disk)
    const work = store.addActivity('Work')
    store.schedule([{ kind: 'add', span: block('a', 9 * H, 10 * H, work.id) }])
    store.start(work.id, 11 * H)
    await store.keeps(() => null)
    const held = store.everything()
    const put = refusing(disk)
    const changes: (() => unknown)[] = [
      () => store.stop(12 * H),
      () => store.start(work.id, 12 * H),
      () => store.addActivity('Sport'),
      () => store.changeActivity(work.id, { name: 'Play' }),
      () => store.removeActivity(work.id),
      () => store.schedule(removeBlock(store.spans, 'a')),
      () => store.setGoal(work.id, 'day', H),
      () => store.countAs('site', 'example.com', work.id),
      () => store.record(false),
      () => store.remind(false),
      () => store.undoSchedule(),
      () => {
        store.changeActivity(work.id, { name: 'One' })
        store.changeActivity(work.id, { name: 'Two' })
      },
    ]
    for (const change of changes) {
      said.length = 0
      expect(await store.keeps(change), String(change)).toBeNull()
      expect(store.everything(), String(change)).toEqual(held)
      expect(new Set(said), String(change)).toEqual(new Set([NOT_KEPT]))
    }
    expect(store.running.map((one) => one.start)).toEqual([11 * H])
    expect(await store.bring([{ kind: 'span', id: 'b', value: { start: 1, end: 2 } }])).toBe(0)
    put.mockRestore()
    expect((await opened(disk)).everything()).toEqual(held)
    expect(await store.keeps(() => store.undoSchedule())).toBe(true)
    expect(store.running).toEqual([])
    expect(store.spans.map((one) => one.id)).toEqual(['a'])
  })
  test('leaves Undo and Redo where they were', async () => {
    const disk = memory('redo')
    const store = await opened(disk)
    store.schedule([{ kind: 'add', span: block('a', 9 * H, 10 * H, null) }])
    await store.keeps(() => store.undoSchedule())
    const put = refusing(disk)
    expect(await store.keeps(() => store.redoSchedule())).toBeNull()
    expect(store.spans).toEqual([])
    put.mockRestore()
    expect(await store.keeps(() => store.redoSchedule())).toBe(true)
    expect(store.spans.map((one) => one.id)).toEqual(['a'])
  })
  test('is told once when Track itself recorded it, not each minute', async () => {
    const disk = memory('sensed')
    const store = await opened(disk)
    refusing(disk)
    vi.spyOn(disk, 'keepMinutes').mockRejectedValue(new Error('disk full'))
    store.addSpan({ start: 0, end: M })
    store.addSpan({ start: M, end: 2 * M })
    store.keepMinutes([{ at: 0 } as Parameters<TimeStore['keepMinutes']>[0][number]], M)
    await store.keeps(() => null)
    expect(store.spans).toEqual([])
    expect(said).toEqual([NOT_KEPT])
  })
  test('is refused once when two timers run on the disk and the older cannot be stopped', async () => {
    const disk = memory('running')
    const store = await opened(disk)
    const running = store.start(store.addActivity('Work').id, 9 * H)
    await store.keeps(() => null)
    const [row] = (await disk.rows()).filter((one) => one.id === running?.id)
    if (!row) throw new Error('nothing runs')
    await disk.put([{ ...row, id: 'later', value: { ...row.value, start: 10 * H } }])
    const put = refusing(disk)
    const two = await opened(disk)
    await two.keeps(() => null)
    expect(put).toHaveBeenCalledTimes(1)
    expect(two.running).toHaveLength(2)
  })
  test('is told when the records do not open, both what was changed before and what is changed after', async () => {
    const store = new TimeStore(() => Promise.reject(new Error('no storage here')))
    const opening = store.opened(at)
    store.addActivity('Before')
    await opening
    await store.keeps(() => null)
    expect(store.activities).toEqual([])
    expect(said).toEqual([NOT_KEPT])
    expect(await store.keeps(() => store.addActivity('After'))).toBeNull()
    expect(store.activities).toEqual([])
  })
  test('and records that did not open once are opened by the next look, not only by a restart', async () => {
    const disk = memory('once')
    ;(await opened(disk)).addActivity('Kept')
    let refusals = 1
    const store = new TimeStore(() => (refusals-- > 0 ? Promise.reject(new Error('disk full')) : Promise.resolve(disk)))
    await store.opened(at)
    expect(store.ready).toBe(false)
    await store.exchange()
    expect(store.activities.map((one) => one.name)).toEqual(['Kept'])
    expect(await store.keeps(() => store.addActivity('Now'))).not.toBeNull()
  })
  test('and the records of one account are neither shown nor written to the next while those of the next open again', async () => {
    const [anna, ben, none] = [memory('anna'), memory('ben'), memory('none')]
    let refusals = 1
    let go: () => void = () => undefined
    const gate = new Promise<void>((done) => (go = done))
    const store = new TimeStore(async (owner) => {
      if (owner !== 'ben') return owner === null ? none : anna
      if (refusals-- > 0) throw new Error('disk full')
      await gate
      return ben
    })
    await store.opened({ ...at, owner: 'anna' })
    const hers = store.addActivity('Hers')
    await store.keeps(() => null)
    await store.opened({ ...at, owner: 'ben' })
    expect(store.activities).toEqual([])
    const again = store.exchange()
    await new Promise((done) => setTimeout(done, 5))
    store.changeActivity(hers.id, { tint: 'teal' })
    store.addActivity('His')
    go()
    await again
    await store.keeps(() => null)
    expect((await ben.rows()).map((row) => row.value?.name)).toEqual(['His'])
    expect((await opened(anna)).activities.map((one) => one.name)).toEqual(['Hers'])
  })
  test('and one made while the records open lands on the disk once they are', async () => {
    const disk = memory('early')
    const store = new TimeStore(() => Promise.resolve(disk))
    const opening = store.opened(at)
    await Promise.resolve()
    store.addActivity('Early')
    await opening
    await store.keeps(() => null)
    expect((await opened(disk)).activities.map((one) => one.name)).toEqual(['Early'])
    expect(said).toEqual([])
  })
})
describe('a block split or merged, and the time of any range with and without the untracked time', () => {
  const now = 20 * H
  const day = [block('a', 9 * H, 11 * H, 'work'), block('b', 12 * H, 13 * H, 'eat'), block('c', 14 * H, null, 'work')]
  test('a block splits where it is cut, the later half keeping its place; merged, it grows over the other and the gap', () => {
    expect(laid(applied(day, splitBlock(day, 'a', 10 * H, now))).slice(0, 2)).toEqual([
      ['work', 9 * H, 10 * H],
      ['work', 10 * H, 11 * H],
    ])
    expect(applied(day, splitBlock(day, 'a', 10 * H, now)).find((one) => one.id === 'a')?.start).toBe(10 * H)
    expect(splitBlock(day, 'a', 11 * H, now)).toEqual([])
    expect(laid(applied(day, mergeBlocks(day, 'a', 'b', now)))).toEqual([
      ['work', 9 * H, 13 * H],
      ['work', 14 * H, null],
    ])
    expect(laid(applied(day, mergeBlocks(day, 'b', 'c', now)))).toEqual([
      ['work', 9 * H, 11 * H],
      ['eat', 12 * H, null],
    ])
  })
  test('the untracked time is every gap the computer was used in, whole, and the blocks without an activity', () => {
    const minutes = Array.from({ length: 30 }, (_, index) => ({
      at: 15 * H + index * M,
      active: 30,
      samples: 12,
      lid: null,
      locked: false,
    }))
    const spans = [block('a', 9 * H, 11 * H, 'work'), block('n', 11 * H, 11.5 * H, null)]
    const off = rangeTotals(spans, minutes, 0, 24 * H, now, { untracked: false })
    expect(off).toEqual({ slices: [{ activity: 'work', ms: 2 * H }], ms: 2 * H, untracked: 0 })
    const on = rangeTotals(spans, minutes, 0, 24 * H, now, { untracked: true })
    expect(on.slices).toEqual([
      { activity: 'work', ms: 2 * H },
      { activity: null, ms: 9 * H },
    ])
    expect(on.ms).toBe(11 * H)
    expect(on.untracked).toBe(9 * H)
  })
  test('a gap not set runs from the block before to the block after, idle time and all', () => {
    const used = (from: number, to: number) =>
      Array.from({ length: Math.round((to - from) / M) }, (_, index) => ({
        at: from + index * M,
        active: 30,
        samples: 12,
        lid: null,
        locked: false,
      }))
    const spans = [
      block('a', 9 * H, 10 * H, 'work'),
      block('b', 12 * H, 13 * H, 'eat'),
      block('c', 14 * H, 15 * H, 'work'),
    ]
    const minutes = [
      ...used(8 * H, 8 * H + 20 * M),
      ...used(10.5 * H, 10.5 * H + 20 * M),
      ...used(16 * H, 16 * H + 20 * M),
    ]
    expect(notSet(spans, minutes, 0, 24 * H, 18 * H)).toEqual([
      { from: 8 * H, to: 9 * H },
      { from: 10 * H, to: 12 * H },
      { from: 15 * H, to: 18 * H },
    ])
    expect(notSet(spans, minutes, 0, 24 * H, 30 * H).at(-1)).toEqual({ from: 15 * H, to: 16 * H + 20 * M })
    expect(notSet(spans, used(12.5 * H, 12.75 * H), 0, 24 * H, 18 * H)).toEqual([])
    const night = [...minutes, ...used(23 * H, 23 * H + 10 * M), ...used(31 * H, 31 * H + 10 * M)]
    const twoDays = [...spans, block('d', 32 * H, 33 * H, 'work')]
    const midnight = new Date(1970, 0, 1).getTime()
    const spansHere = twoDays.map((one) => ({ ...one, start: midnight + one.start, end: midnight + (one.end ?? 0) }))
    const nightHere = night.map((one) => ({ ...one, at: midnight + one.at }))
    const totals = rangeTotals(spansHere, nightHere, midnight, midnight + 48 * H, midnight + 40 * H, {
      untracked: true,
    })
    expect(totals.untracked).toBe(H + 2 * H + 8 * H + 10 * M + H)
    const timer = [block('t', 10 * H + 30_000, null, 'work')]
    expect(notSet(timer, used(9.5 * H, 18 * H), 0, 24 * H, 18 * H)).toEqual([{ from: 9.5 * H, to: 10 * H + 30_000 }])
    const filled = applied(spans, placeBlock(spans, 10 * H, 12 * H, 'read', 18 * H))
    expect(notSet(filled, minutes, 0, 24 * H, 18 * H).map((one) => [one.from, one.to])).toEqual([
      [8 * H, 9 * H],
      [15 * H, 18 * H],
    ])
  })
})
