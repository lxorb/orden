import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import { openTimeDisk } from './disk'
import { FakeTimeServer, memoryDisk, OLD_SERVER } from './fake-server'
import { activityOf } from './records'
import { mergeBlocks, moveBlock, placeBlock, removeBlock, resizeBlock, setActivity, splitBlock } from './schedule'
import { TimeStore } from './store.svelte'

const M = 60_000
let owners = 0
const owner = () => `owner-${(owners += 1)}`
async function opened(who: string | null, server: FakeTimeServer | typeof OLD_SERVER | null) {
  const store = new TimeStore()
  await store.opened({ owner: who, server, device: 'here' })
  return store
}
async function devices() {
  const server = new FakeTimeServer()
  const who = owner()
  const here = await opened(who, server)
  const there = new TimeStore((name) => openTimeDisk(name === null ? null : `${name}-elsewhere`))
  await there.opened({ owner: who, server, device: 'there' })
  const met = async () => {
    for (const one of [here, there, here, there]) await one.exchange()
  }
  const [uni, sport] = [here.addActivity('Uni'), here.addActivity('Sport')]
  await met()
  return { here, there, met, uni, sport }
}
describe('the time a person records', () => {
  test('a timer runs until it is stopped, and starting another stops the first', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni', 'teal')
    const sport = store.addActivity('Sport')
    expect(store.start('no such activity', M)).toBeNull()
    store.start(uni.id, M)
    expect(store.running.map((one) => one.activity)).toEqual([uni.id])
    store.start(sport.id, 5 * M)
    expect(store.running.map((one) => one.activity)).toEqual([sport.id])
    store.stop(9 * M)
    expect(store.running).toEqual([])
    expect(store.spans.map((one) => [one.activity, one.start, one.end, one.source])).toEqual([
      [uni.id, M, 5 * M, 'timer'],
      [sport.id, 5 * M, 9 * M, 'timer'],
    ])
    expect(store.lastUsed?.name).toBe('Sport')
  })
  test('a timer stopped or changed within its first minute keeps nothing', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni')
    const sport = store.addActivity('Sport')
    store.start(uni.id, 10 * M)
    store.start(sport.id, 10 * M + 1000)
    store.stop(10 * M + 50_000)
    expect(store.spans).toEqual([])
    store.start(uni.id, 20 * M)
    store.stop(20 * M - 1000)
    expect(store.spans.map((one) => [one.start, one.end])).toEqual([[20 * M, 20 * M]])
  })
  test('a span added by hand is edited and taken away, and refuses to end before it starts', async () => {
    const store = await opened(owner(), null)
    const span = store.addSpan({ start: 100, end: 200, tags: ['reading'], note: 'ch. 3' })
    store.changeSpan(span.id, { end: 50 })
    expect(store.span(span.id)?.end).toBe(200)
    store.changeSpan(span.id, { end: 300 })
    expect(store.span(span.id)?.end).toBe(300)
    store.schedule(removeBlock(store.spans, span.id))
    expect(store.spans).toEqual([])
  })
  test('keeps its spans in order of their start as each is added, moved or taken away', async () => {
    const store = await opened(owner(), null)
    const late = store.addSpan({ start: 300, end: 400 })
    const early = store.addSpan({ start: 100, end: 150 })
    const middle = store.addSpan({ start: 200, end: 250 })
    store.changeSpan(late.id, { start: 50 })
    store.schedule(removeBlock(store.spans, middle.id))
    expect(store.spans.map((one) => [one.id, one.start])).toEqual([
      [late.id, 50],
      [early.id, 100],
    ])
  })
  test('an activity moved to another place keeps the others in their order', async () => {
    const store = await opened(owner(), null)
    for (const name of ['A', 'B', 'C', 'D']) store.addActivity(name)
    const id = (name: string) => store.activities.find((one) => one.name === name)?.id ?? ''
    store.moveActivity(id('D'), 0)
    expect(store.activities.map((one) => one.name)).toEqual(['D', 'A', 'B', 'C'])
    store.moveActivity(id('D'), 9)
    expect(store.activities.map((one) => one.name)).toEqual(['A', 'B', 'C', 'D'])
    store.changeActivity(id('B'), { archived: true })
    store.moveActivity(id('A'), 1)
    expect(store.activities.filter((one) => !one.archived).map((one) => one.name)).toEqual(['C', 'A', 'D'])
  })
  test('the order given to the activities reaches the other devices, and two orders given at once settle the same on both', async () => {
    const server = new FakeTimeServer()
    const who = owner()
    const one = await opened(who, server)
    for (const name of ['A', 'B', 'C', 'D']) one.addActivity(name)
    await one.exchange()
    const other = new TimeStore((name) => openTimeDisk(name === null ? null : `${name}-elsewhere`))
    await other.opened({ owner: who, server, device: 'there' })
    await other.exchange()
    const names = (store: TimeStore) => store.activities.map((each) => each.name)
    const id = (name: string) => one.activities.find((each) => each.name === name)?.id ?? ''
    const synced = async () => {
      for (let round = 0; round < 3; round += 1) {
        await one.exchange()
        await other.exchange()
      }
    }
    one.moveActivity(id('D'), 0)
    await synced()
    expect(names(other)).toEqual(['D', 'A', 'B', 'C'])
    one.moveActivity(id('A'), 3)
    other.moveActivity(id('B'), 0)
    await synced()
    expect(names(one)).toEqual(names(other))
    expect([...names(one)].sort()).toEqual(['A', 'B', 'C', 'D'])
    const settled = names(one)
    other.changeActivity(id('C'), { tint: 'green' })
    await synced()
    expect(names(one)).toEqual(settled)
    expect(one.activity(id('C'))?.tint).toBe('green')
  })
  test('a colour of its own reaches the other devices, and an older app reads the nearest accent and keeps it (lxorb/orden-feedback#14)', async () => {
    const server = new FakeTimeServer()
    const who = owner()
    const one = await opened(who, server)
    const uni = one.addActivity('Uni')
    one.changeActivity(uni.id, { tint: '#FF7F2A' })
    expect(one.activity(uni.id)?.tint).toBe('#ff7f2a')
    await one.exchange()
    const other = new TimeStore((name) => openTimeDisk(name === null ? null : `${name}-elsewhere`))
    await other.opened({ owner: who, server, device: 'there' })
    await other.exchange()
    expect(other.activity(uni.id)?.tint).toBe('#ff7f2a')
    const written = server.entries.get(`activity:${uni.id}`)?.value
    expect([written?.tint, written?.colour]).toEqual(['orange', '#ff7f2a'])
    const older = { name: 'Uni', tint: 'orange', order: 2 }
    expect(activityOf(uni.id, older)?.tint).toBe('orange')
    expect(activityOf(uni.id, { ...older, colour: 'chartreuse' })?.tint).toBe('orange')
    one.changeActivity(uni.id, { tint: 'teal' })
    await one.exchange()
    await other.exchange()
    expect(other.activity(uni.id)?.tint).toBe('teal')
    expect(server.entries.get(`activity:${uni.id}`)?.value).not.toHaveProperty('colour')
  })
  test('the last activity used stays apart from the order, and goals follow the order', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni')
    const sport = store.addActivity('Sport')
    store.setGoal(uni.id, 'week', 3_600_000)
    store.setGoal(sport.id, 'day', 3_600_000)
    store.setGoal(uni.id, 'day', 3_600_000)
    expect(store.goals.map((one) => [one.activity, one.per])).toEqual([
      [uni.id, 'day'],
      [uni.id, 'week'],
      [sport.id, 'day'],
    ])
    store.start(uni.id, M)
    store.stop(5 * M)
    store.moveActivity(uni.id, 1)
    expect(store.activities.map((one) => one.name)).toEqual(['Sport', 'Uni'])
    expect(store.goals.map((one) => one.activity)).toEqual([sport.id, uni.id, uni.id])
    expect(store.lastUsed?.name).toBe('Uni')
  })
  test('taking an activity away leaves its spans without one', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni')
    store.addSpan({ start: 1, end: 2, activity: uni.id })
    store.removeActivity(uni.id)
    expect(store.activities).toEqual([])
    expect(store.spans.map((one) => one.activity)).toEqual([null])
  })
  test('reaches another device through the account', async () => {
    const server = new FakeTimeServer()
    const who = owner()
    const one = await opened(who, server)
    one.start(one.addActivity('Uni').id, 10 * M)
    await one.exchange()
    const other = new TimeStore((one) => openTimeDisk(one === null ? null : `${one}-elsewhere`))
    await other.opened({ owner: who, server, device: 'there' })
    await other.exchange()
    expect(other.running.map((span) => span.device)).toEqual(['here'])
    other.stop(20 * M)
    await other.exchange()
    await one.exchange()
    expect(one.running).toEqual([])
    expect(one.spans[0]?.end).toBe(20 * M)
  })
  test('a span too large for the account keeps the rest from waiting behind it', async () => {
    const server = new FakeTimeServer()
    const who = owner()
    const one = await opened(who, server)
    one.addSpan({ start: 10 * M, end: 20 * M, note: '漢'.repeat(2000), tags: ['x'.repeat(2000)] })
    const pasted = one.addSpan({ start: 30 * M, end: 40 * M })
    one.changeSpan(pasted.id, { note: 'words '.repeat(1000) })
    const short = one.addSpan({ start: 50 * M, end: 60 * M, note: 'Lunch' })
    await one.exchange()
    const other = new TimeStore((one) => openTimeDisk(one === null ? null : `${one}-elsewhere`))
    await other.opened({ owner: who, server, device: 'there' })
    await other.exchange()
    expect(other.spans.map((span) => span.id)).toEqual([pasted.id, short.id])
    expect(other.spans[0]?.note).toBe(one.span(pasted.id)?.note)
  })
  test('keeps everything on the device against a server that has no time records', async () => {
    const who = owner()
    const store = await opened(who, OLD_SERVER)
    store.addActivity('Uni')
    await store.exchange()
    const server = new FakeTimeServer()
    const later = await opened(who, server)
    await later.exchange()
    expect([...server.entries.values()].map((one) => one.value?.name)).toEqual(['Uni'])
  })
  test('what a version before this one had not sent is sent, and does not take the place of a later record unseen', async () => {
    const who = owner()
    const disk = await openTimeDisk(who)
    const older = (id: string, name: string, dirty: number) => ({ kind: 'activity', id, value: { name }, dirty, at: 1 })
    await new Promise<void>((done, failed) => {
      const opening = indexedDB.open(disk.name)
      opening.onerror = () => failed(opening.error ?? new Error('not opened'))
      opening.onsuccess = () => {
        const tx = opening.result.transaction('rows', 'readwrite')
        for (const one of [older('fresh', 'Uni', 1), older('both', 'Sport', 2), older('also', 'Read', 3)])
          tx.objectStore('rows').put({ ...one, key: `${one.kind}\u0000${one.id}` })
        tx.oncomplete = () => {
          opening.result.close()
          done()
        }
      }
    })
    disk.close()
    const server = new FakeTimeServer()
    const elsewhere = { name: 'Run', tint: 'teal' }
    await server.push(['both', 'also'].map((id) => ({ kind: 'activity', id, value: elsewhere })))
    const store = await opened(who, server)
    await store.exchange()
    expect(Object.fromEntries([...server.entries.values()].map((one) => [one.id, one.value]))).toEqual({
      both: { name: 'Sport', tint: 'teal' },
      also: { name: 'Read', tint: 'teal' },
      fresh: { name: 'Uni' },
    })
  })
  test('a timer another device stopped stays stopped when a note is given to it here at the same time', async () => {
    const who = owner()
    const server = new FakeTimeServer()
    const here = await opened(who, server)
    const work = here.addActivity('Work')
    const id = here.start(work.id, 10 * M)?.id ?? ''
    await here.exchange()
    const there = new TimeStore((one) => openTimeDisk(one === null ? null : `${one}-elsewhere`))
    await there.opened({ owner: who, server, device: 'there' })
    await there.exchange()
    there.stop(20 * M)
    here.changeSpan(id, { note: 'Review' })
    await there.exchange()
    await here.exchange()
    await there.exchange()
    for (const store of [here, there]) expect(store.span(id)).toMatchObject({ end: 20 * M, note: 'Review' })
  })
  test('counts a space as an activity, changes it, and lets it go with the activity', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni')
    const sport = store.addActivity('Sport')
    store.countAs('space', 'space-1', uni.id)
    store.countAs('space', 'space-1', sport.id)
    expect(store.rules.map((one) => [one.place, one.activity])).toEqual([['space-1', sport.id]])
    store.countAs('site', 'moodle.ethz.ch', uni.id)
    store.removeActivity(sport.id)
    expect(store.rules.map((one) => one.place)).toEqual(['moodle.ethz.ch'])
    store.countAs('site', 'moodle.ethz.ch', null)
    expect(store.rules).toEqual([])
  })
  test('a place given an activity on two devices at once counts as one and the same on both, and as nothing once taken off', async () => {
    const { here, there, met, uni, sport } = await devices()
    for (let round = 0; round < 8; round += 1) {
      const site = `site-${round}`
      here.countAs('site', site, uni.id)
      there.countAs('site', site, sport.id)
      await met()
      const said = [here, there].flatMap((store) => store.rules.filter((one) => one.place === site))
      expect([said.length, new Set(said.map((one) => one.activity)).size]).toEqual([2, 1])
      if (round % 2) here.countAs('site', site, null)
      else here.removeActivity(said[0]?.activity ?? '')
      await met()
      for (const store of [here, there]) expect(store.ruleFor('site', site)).toBeNull()
      here.undoSchedule()
      await met()
    }
  })
  test('keeps one goal of each length for an activity, the same on every device', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni')
    store.setGoal(uni.id, 'day', 3_600_000)
    store.setGoal(uni.id, 'day', 7_200_000)
    store.setGoal(uni.id, 'week', 36_000_000)
    expect(store.goals.map((one) => [one.per, one.ms])).toEqual([
      ['day', 7_200_000],
      ['week', 36_000_000],
    ])
    store.setGoal(uni.id, 'week', null)
    expect(store.goalFor(uni.id, 'week')).toBeNull()
    store.removeActivity(uni.id)
    expect(store.goals).toEqual([])
  })
  test('an activity keeps its icon, and one written before icons has none', async () => {
    const store = await opened(owner(), null)
    const uni = store.addActivity('Uni', null, null, 'graduation-cap')
    const plain = store.addActivity('Plain')
    expect(store.activity(uni.id)?.icon).toBe('graduation-cap')
    expect(store.activity(plain.id)?.icon).toBeNull()
    store.changeActivity(plain.id, { icon: '🍝' })
    expect(store.activity(plain.id)?.icon).toBe('🍝')
    expect(activityOf('old', { name: 'Old', tint: 'teal' })?.icon).toBeNull()
    expect(activityOf('odd', { name: 'Odd', icon: 4 })?.icon).toBeNull()
  })
  test('keeps the minutes on the device, and only the last ninety days of them', async () => {
    const store = await opened(owner(), null)
    const day = 24 * 3_600_000
    const minute = (at: number) => ({
      at,
      active: 30,
      samples: 12,
      lid: true,
      locked: false,
    })
    store.keepMinutes([minute(0), minute(60_000)], 10 * day)
    await new Promise((go) => setTimeout(go, 20))
    expect((await store.minutes(0, day)).map((one) => one.at)).toEqual([0, 60_000])
    store.keepMinutes([minute(100 * day)], 100 * day)
    await new Promise((go) => setTimeout(go, 20))
    expect((await store.minutes(0, 101 * day)).map((one) => one.at)).toEqual([100 * day])
  })
  test('brings in what another export holds, and nothing it has already', async () => {
    const from = await opened(owner(), null)
    from.addSpan({ start: 1, end: 2, note: 'kept' })
    from.addActivity('Uni')
    const into = await opened(owner(), null)
    expect(await into.bring(from.everything())).toBe(2)
    expect(await into.bring(from.everything())).toBe(0)
    expect(into.spans.map((one) => one.note)).toEqual(['kept'])
    expect(into.activities.map((one) => one.name)).toEqual(['Uni'])
  })
  test('carries what was recorded signed out into the account, once', async () => {
    const local = await opened(null, null)
    local.addActivity('Before')
    await new Promise((go) => setTimeout(go, 20))
    const server = new FakeTimeServer()
    const signed = await opened(owner(), server)
    await signed.exchange()
    expect(signed.activities.map((one) => one.name)).toEqual(['Before'])
    expect([...server.entries.values()]).toHaveLength(1)
    const signedOut = await opened(null, null)
    expect(signedOut.activities).toEqual([])
  })
  test('of what the account and the signed-out records both hold, the later change stays when they are joined', async () => {
    const who = owner()
    const signed = await opened(who, null)
    const [uni, sport] = [signed.addActivity('Uni'), signed.addActivity('Sport')]
    signed.setGoal(uni.id, 'day', 1 * M)
    await signed.keeps(() => null)
    const out = await openTimeDisk(null)
    const now = Date.now()
    const [mine] = signed.everything().filter((one) => one.kind === 'goal')
    if (!mine) throw new Error('no goal')
    const activity = (id: string, name: string, at: number) =>
      ({ kind: 'activity', id, value: { name, order: 1 }, seq: 0, own: [undefined], at }) as const
    await out.put([
      { ...mine, value: null, seq: 0, own: [mine.value], at: now + M },
      activity(uni.id, 'Later', now + M),
      activity(sport.id, 'Earlier', now - M),
    ])
    const again = await opened(null, null)
    await again.opened({ owner: who, server: null, device: 'here' })
    expect([again.activity(uni.id)?.name, again.activity(sport.id)?.name, again.goals]).toEqual(['Later', 'Sport', []])
    expect(await out.rows()).toEqual([])
    out.close()
  })
  test('minutes read late for the account that was open before do not show in the next', async () => {
    const first = owner()
    const disk = memoryDisk(first)
    const store = new TimeStore((who) => (who === first ? Promise.resolve(disk) : openTimeDisk(who)))
    await store.opened({ owner: first, server: null, device: 'here' })
    let answer: (list: []) => void = () => undefined
    disk.minutes = () => new Promise((done) => (answer = done))
    const reading = store.minutesRead.read(0, M)
    await store.opened({ owner: owner(), server: null, device: 'here' })
    answer([])
    await reading
    expect(store.minutesRead.of(0, M)).toBeNull()
  })
  test('reaches no account but the one whose records are open while it switches', async () => {
    const first = owner()
    const written = await opened(first, null)
    written.addActivity('Mine')
    await new Promise((go) => setTimeout(go, 20))
    let release: () => void = () => undefined
    const held = new Promise<void>((done) => (release = done))
    const store = new TimeStore(async (who) => {
      if (who === first) await held
      return openTimeDisk(who)
    })
    const theirs = new FakeTimeServer()
    const opening = store.opened({ owner: first, server: null, device: 'here' })
    const exchanging = store.exchange()
    const switching = store.opened({ owner: owner(), server: theirs, device: 'here' })
    release()
    await opening
    await switching
    await exchanging
    expect(theirs.entries.size).toBe(0)
  })
  test('what one window writes shows in another window of the same records at once', async () => {
    const who = owner()
    const one = await opened(who, null)
    const two = await opened(who, null)
    const uni = one.addActivity('Uni')
    const timer = one.start(uni.id, 10 * M)
    if (!timer) throw new Error('the timer did not start')
    await vi.waitFor(() => expect(two.running.map((span) => span.id)).toEqual([timer.id]))
    expect(two.activity(uni.id)?.name).toBe('Uni')
    two.stop(30 * M)
    await vi.waitFor(() => expect(one.running).toEqual([]))
    expect(one.span(timer.id)?.end).toBe(30 * M)
    one.start(uni.id, 40 * M)
    await vi.waitFor(() => expect(two.running).toHaveLength(1))
    expect(two.span(timer.id)?.end).toBe(30 * M)
    expect(one.span(timer.id)?.end).toBe(30 * M)
  })
  test('two windows that change one entry at once both show the one that is on the disk', async () => {
    const who = owner()
    const one = await opened(who, null)
    const two = await opened(who, null)
    const span = one.addSpan({ start: 0, end: M, note: 'first' })
    await vi.waitFor(() => expect(two.span(span.id)?.note).toBe('first'))
    two.changeSpan(span.id, { note: 'two' })
    one.changeSpan(span.id, { note: 'one' })
    await new Promise((go) => setTimeout(go, 50))
    const kept = (await opened(who, null)).span(span.id)?.note
    expect([one.span(span.id)?.note, two.span(span.id)?.note]).toEqual([kept, kept])
  })
  test.each(['', 'the account was not reached again', 'the disk refused the page'])(
    'an entry changed while it is sent is on the disk as changed, and nothing of another device is lost (%s)',
    async (then) => {
      const who = owner()
      const server = new FakeTimeServer()
      const store = await opened(who, server)
      await store.exchange()
      const span = store.addSpan({ start: M, end: 10 * M, note: 'before' })
      const sent = store.addSpan({ start: 20 * M, end: 30 * M, note: 'sent' })
      await store.keeps(() => null)
      const nothing = { entries: [], cursor: 0, more: false }
      const pull = vi.spyOn(server, 'pull').mockResolvedValueOnce(nothing)
      pull.mockImplementationOnce(async (since) => {
        await store.keeps(() => store.changeSpan(span.id, { note: 'after' }))
        await server.push([{ kind: 'span', id: sent.id, value: { start: 20 * M, end: 30 * M, note: 'theirs' } }])
        if (then === 'the account was not reached again') throw new Error('offline')
        pull.mockRestore()
        const page = await server.pull(since)
        if (then !== 'the disk refused the page') return page
        const refusing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
          refusing.mockRestore()
          throw new Error('disk full')
        })
        return page
      })
      await store.exchange()
      pull.mockRestore()
      const again = await opened(who, null)
      expect(again.span(span.id)?.note).toBe('after')
      await again.opened({ owner: who, server, device: 'here' })
      await again.exchange()
      expect([again.span(span.id)?.note, again.span(sent.id)?.note]).toEqual(['after', 'theirs'])
      expect(server.entries.get(`span:${sent.id}`)?.value?.note).toBe('theirs')
    },
  )
  test('a window opened as another writes still hears what it wrote', async () => {
    const who = owner()
    const one = await opened(who, null)
    const two = new TimeStore()
    const opening = two.opened({ owner: who, server: null, device: 'here' })
    const span = one.addSpan({ start: 0, end: M })
    await opening
    await vi.waitFor(() => expect(two.span(span.id)).not.toBeNull())
  })
})
describe('undo in Track', () => {
  const seeded = (seed: number) => {
    let state = seed
    return (below: number) => {
      state = (state * 48_271) % 2_147_483_647
      return state % below
    }
  }
  const held = (store: TimeStore) => store.everything().sort((one, other) => one.id.localeCompare(other.id))
  const SEEDS = Array.from({ length: 60 }, (_, index) => index + 1)
  function changed(store: TimeStore, any: (below: number) => number, now: number) {
    const { spans, activities } = store
    const id = spans[any(spans.length || 1)]?.id ?? ''
    const other = spans[any(spans.length || 1)]?.id ?? ''
    const activity = activities[any(activities.length || 1)]?.id ?? ''
    const at = any(now / M) * M
    const until = at + (1 + any(30)) * M
    const all: (() => unknown)[] = [
      () => store.start(activity, now),
      () => store.start(activity, now),
      () => store.stop(now),
      () => store.removeActivity(activity),
      () => store.schedule(placeBlock(spans, at, until, activity, now)),
      () => store.schedule(moveBlock(spans, id, at, now)),
      () => store.schedule(resizeBlock(spans, id, at, until, now)),
      () => store.schedule(splitBlock(spans, id, at, now)),
      () => store.schedule(mergeBlocks(spans, id, other, now)),
      () => store.schedule(setActivity(spans, id, activity)),
      () => store.schedule(removeBlock(spans, id)),
    ]
    all[any(all.length)]?.()
  }
  test('takes back one change after another in any order of changes, brings each again, and never runs two timers', async () => {
    for (const seed of SEEDS) {
      const any = seeded(seed)
      const store = await opened(owner(), null)
      for (const name of ['A', 'B', 'C', 'D']) store.addActivity(name)
      const was = [held(store)]
      let at = 0
      for (let turn = 1; turn <= 40; turn += 1) {
        const doing = any(4)
        if (doing === 0) {
          expect(store.undoSchedule(), `seed ${seed}`).toBe(at > 0)
          at = Math.max(0, at - 1)
        } else if (doing === 1) {
          expect(store.redoSchedule(), `seed ${seed}`).toBe(at < was.length - 1)
          at = Math.min(was.length - 1, at + 1)
        } else {
          const before = JSON.stringify(held(store))
          changed(store, any, turn * 10 * M)
          if (JSON.stringify(held(store)) !== before) {
            was.splice((at += 1), Infinity, held(store))
          }
        }
        expect(held(store), `seed ${seed}, turn ${turn}`).toEqual(was[at])
        expect(store.running.length, `seed ${seed}, turn ${turn}`).toBeLessThan(2)
      }
      while (store.undoSchedule()) expect(store.running.length).toBeLessThan(2)
      expect(held(store), `seed ${seed}`).toEqual(was[0])
    }
  })
  test('of a change to a running timer keeps the end another device gave it since, and what else that device wrote', async () => {
    const { here, there, met, uni, sport } = await devices()
    const timer = here.start(uni.id, 10 * M)
    if (!timer) throw new Error('the timer did not start')
    here.schedule(setActivity(here.spans, timer.id, sport.id))
    here.schedule(resizeBlock(here.spans, timer.id, 5 * M, 0, 30 * M))
    await met()
    there.stop(60 * M)
    there.changeSpan(timer.id, { note: 'there' })
    await met()
    expect([here.undoSchedule(), here.undoSchedule(), here.undoSchedule()]).toEqual([true, true, true])
    expect(here.spans.map((one) => [one.activity, one.start, one.end, one.note])).toEqual([
      [uni.id, 10 * M, 60 * M, 'there'],
    ])
    expect(here.undoSchedule()).toBe(false)
  })
  test('of a move leaves a block another device made too short for it where it is', async () => {
    const { here, there, met, uni } = await devices()
    here.schedule(placeBlock(here.spans, 30 * M, 40 * M, uni.id, 90 * M))
    const id = here.spans[0]?.id ?? ''
    here.schedule(moveBlock(here.spans, id, 10 * M, 90 * M))
    await met()
    there.changeSpan(id, { end: 25 * M })
    await met()
    here.undoSchedule()
    expect([here.span(id)?.start, here.span(id)?.end]).toEqual([10 * M, 25 * M])
  })
  test('two devices that each started a timer end up with the later one running and the earlier one ended at its start', async () => {
    const { here, there, met, uni, sport } = await devices()
    here.start(uni.id, 10 * M)
    there.start(sport.id, 20 * M)
    await met()
    for (const store of [here, there]) {
      expect(store.spans.map((one) => [one.activity, one.start, one.end])).toEqual([
        [uni.id, 10 * M, 20 * M],
        [sport.id, 20 * M, null],
      ])
    }
    there.stop(30 * M)
    await met()
    expect(here.running).toEqual([])
  })
  test('a change worked out while a timer ran, and made after it stopped, leaves its end', async () => {
    const store = await opened(owner(), null)
    const [uni, sport] = [store.addActivity('Uni'), store.addActivity('Sport')]
    store.start(uni.id, 10 * M)
    const writes = setActivity(store.spans, store.spans[0]?.id ?? '', sport.id)
    store.stop(20 * M)
    store.schedule(writes)
    expect(store.spans.map((one) => [one.activity, one.end])).toEqual([[sport.id, 20 * M]])
    store.undoSchedule()
    expect(store.spans.map((one) => [one.activity, one.end])).toEqual([[uni.id, 20 * M]])
  })
  test('reaches no change of the account that was open before', async () => {
    const store = await opened(owner(), null)
    store.start(store.addActivity('Uni').id, 10 * M)
    store.stop(20 * M)
    await store.opened({ owner: owner(), server: null, device: 'here' })
    expect([store.undoSchedule(), store.redoSchedule(), store.spans]).toEqual([false, false, []])
  })
})
