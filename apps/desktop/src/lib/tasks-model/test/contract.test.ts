import { describe, expect, test, vi } from 'vitest'
import {
  BY_HAND,
  NO_LIST,
  followingMoves,
  columnsOf,
  labelsOf,
  LIMITS,
  momentOf,
  occurrenceField,
  occurrenceOf,
  occurrenceSeen,
  pickedTodos,
  shownTodos,
  SORTS,
  sortedTodos,
  type StoreWorld,
  type Todo,
  type TodoPatch,
  type TodoServer,
  TodoStore,
} from '../src/api'
import { added, MemoryTodoDisk, MemoryTodoServer, storeOn, todoOf as todo } from './fakes'
import { type Kept, pulled, type TodoDisk, TodoRecords, written } from '../src/records'

class HeldDisk extends MemoryTodoDisk {
  holding = false
  readonly waiting: (() => void)[] = []
  override put(...sent: Parameters<MemoryTodoDisk['put']>): ReturnType<MemoryTodoDisk['put']> {
    if (!this.holding) return super.put(...sent)
    return new Promise((done) => this.waiting.push(() => void super.put(...sent).then(done)))
  }
}
class PagedServer implements TodoServer {
  paging = false
  pages = 0
  readonly sent: string[][] = []
  open: () => void = () => undefined
  private readonly gate = new Promise<void>((done) => (this.open = done))
  constructor(private readonly real: TodoServer) {}
  push(changes: Parameters<TodoServer['push']>[0]): ReturnType<TodoServer['push']> {
    const named = (fields: object) => Object.keys(fields).filter((key) => key !== 'kind')
    this.sent.push(...changes.map((one) => named(one.fields).sort()))
    return this.real.push(changes)
  }
  async pull(since: number): ReturnType<TodoServer['pull']> {
    const got = await this.real.pull(since)
    if (!this.paging || !got) return got
    this.pages += 1
    if (this.pages === 1) return { ...got, more: true }
    await this.gate
    return got
  }
}
const TODAY = '2026-11-14'
const NOON = Date.parse(`${TODAY}T12:00:00`)
let clock = NOON
function world(server: MemoryTodoServer | null, disks = new Map<string, MemoryTodoDisk>()) {
  const made: StoreWorld = {
    started: () => Promise.resolve(),
    openDisk: async (owner) => {
      const key = owner ?? ''
      const held = disks.get(key) ?? new MemoryTodoDisk()
      disks.set(key, held)
      return held
    },
    now: () => (clock += 1),
  }
  const store = new TodoStore(made)
  const open = (owner: string | null) =>
    store.opened({ owner, server: owner === null || server === null ? null : server.forUser(owner) })
  return { store, open, disks }
}
describe('the times of a todo', () => {
  const opened = async () => {
    const { store, open } = world(null)
    await open(null)
    const made = await added(store, { title: 'Dentist', start: TODAY, startTime: '13:00', deadline: TODAY })
    return { store, id: made.id }
  }
  test('are kept on their day, move with it, and go when it goes', async () => {
    const { store, id } = await opened()
    expect(store.todo(id)).toMatchObject({ startTime: '13:00', deadlineTime: null })
    await store.change(BY_HAND, id, { start: '2026-11-16' })
    expect(store.todo(id)).toMatchObject({ start: '2026-11-16', startTime: '13:00' })
    await store.change(BY_HAND, id, { start: null })
    await store.change(BY_HAND, id, { start: '2026-11-17' })
    expect(store.todo(id)).toMatchObject({ start: '2026-11-17', startTime: null })
  })
  test('are refused without a day or when they are no time', async () => {
    const { store, id } = await opened()
    expect((await store.add(NO_LIST, { title: 'x', startTime: '13:00' })).ok).toBe(false)
    expect((await store.change(BY_HAND, id, { deadline: null, deadlineTime: '13:00' })).ok).toBe(false)
    for (const wrong of ['24:00', '9:00', '13:60', 'noon', ''])
      expect((await store.change(BY_HAND, id, { startTime: wrong })).ok).toBe(false)
    expect(store.todo(id)?.startTime).toBe('13:00')
  })
  test('stay on a repeating todo, on its done copy and after it is undone', async () => {
    const { store, id } = await opened()
    await store.change(BY_HAND, id, { repeat: 'every day', deadlineTime: '18:00' })
    await store.change(BY_HAND, id, { done: true })
    const times = { startTime: '13:00', deadlineTime: '18:00' }
    expect(store.todo(id)).toMatchObject({ start: '2026-11-15', deadline: '2026-11-15', ...times })
    expect(store.todos.find((one) => one.done)).toMatchObject({ start: TODAY, deadline: TODAY, ...times })
    await store.change(BY_HAND, id, { done: false })
    expect(store.todo(id)).toMatchObject({ start: TODAY, deadline: TODAY, ...times })
  })
  test('survive an app that knows only days, and one it left without a day does not come back', async () => {
    const { store, id } = await opened()
    const server = new MemoryTodoServer()
    await store.opened({ owner: 'ann', server: server.forUser('ann') })
    await store.exchange()
    const old = new TodoRecords(new MemoryTodoDisk(), () => NOON + 60_000)
    const send = async (fields: Record<string, string | boolean | null>) => {
      await old.exchange(server.forUser('ann'))
      await old.change([{ id, fields }], null)
      await old.exchange(server.forUser('ann'))
      await store.exchange()
    }
    await send({ title: 'Dentist, again', start: '2026-11-20' })
    expect(store.todo(id)).toMatchObject({ title: 'Dentist, again', start: '2026-11-20', startTime: '13:00' })
    await send({ start: null })
    expect(store.todo(id)).toMatchObject({ start: null, startTime: null })
    await store.change(BY_HAND, id, { start: '2026-11-21' })
    expect(store.todo(id)).toMatchObject({ start: '2026-11-21', startTime: null })
  })
})
test('what the app mends never wins over what a person did to the same todo in the same instant', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const [app, person] = [0, 1].map(() => new TodoRecords(new MemoryTodoDisk(), () => NOON)) as [
    TodoRecords,
    TodoRecords,
  ]
  await app.change([{ id: 'a', fields: { deadline: '2026-11-14' } }], null)
  for (const one of [app, person]) await one.exchange(server)
  await app.change([{ id: 'a', fields: { deadline: '2026-11-17' }, by: 'mend' }], null)
  await person.change([{ id: 'a', fields: { deadline: '2026-11-20' } }], null)
  for (const one of [app, person, app]) await one.exchange(server)
  expect([app, person].map((one) => one.fieldsOf('a')?.deadline)).toEqual(['2026-11-20', '2026-11-20'])
})
describe('a repeating todo', () => {
  const opened = async (server: MemoryTodoServer | null = null) => {
    const { store, open } = world(server)
    await open(server && 'u')
    const add = async (repeat: string, start: string | null, deadline: string | null = null) => {
      const made = await added(store, {
        title: 'Pay rent',
        repeat,
        start,
        deadline,
        subtasks: [{ id: 's', title: 'Log in', done: true }],
      })
      return made.id
    }
    const copies = () => store.todos.filter((one) => one.done && one.title === 'Pay rent')
    return { store, add, copies }
  }
  test('done on a fixed day moves to the next date and leaves a done copy behind', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every month on the 1st', null, '2026-11-01')
    const kept = await store.change(BY_HAND, id, { done: true })
    expect(kept.ok && kept.value).toMatchObject({
      done: false,
      deadline: '2026-12-01',
      repeat: 'every month on the 1st',
    })
    expect(store.todo(id)?.subtasks).toEqual([{ id: 's', title: 'Log in', done: false }])
    expect(copies()).toHaveLength(1)
    expect(copies()[0]).toMatchObject({ deadline: '2026-11-01', repeat: null, done: true })
    await store.change(BY_HAND, id, { done: true })
    expect(store.todo(id)?.deadline).toBe('2027-01-01')
    expect(
      copies()
        .map((one) => one.deadline)
        .sort(),
    ).toEqual(['2026-11-01', '2026-12-01'])
  })
  test('done when it counts from done moves on from today', async () => {
    const { store, add } = await opened()
    const id = await add('every! 10 days', '2026-11-01')
    expect(store.todo(id)?.repeat).toBe('every 10 days when done')
    await store.change(BY_HAND, id, { done: true })
    expect(store.todo(id)?.start).toBe('2026-11-24')
  })
  test('undone again goes back to where it was and its done copy goes', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every week', '2026-11-02', '2026-11-04')
    await store.change(BY_HAND, id, { done: true })
    await store.change(BY_HAND, id, { done: false, priority: 3 })
    expect(store.todo(id)).toMatchObject({ deadline: '2026-11-18', priority: 3 })
    expect(copies()).toHaveLength(1)
    await store.change(BY_HAND, id, { done: false })
    expect(store.todo(id)).toMatchObject({ start: '2026-11-02', deadline: '2026-11-04', done: false })
    expect(store.todo(id)?.subtasks).toEqual([{ id: 's', title: 'Log in', done: true }])
    expect(copies()).toHaveLength(0)
  })
  test('undone on a date that was done before, it gives back the done copy of then as it was', async () => {
    const { store, add, copies } = await opened(new MemoryTodoServer())
    const id = await add('every day', null, TODAY)
    await store.change(BY_HAND, id, { done: true })
    const [first] = copies()
    if (!first) throw new Error('no done copy')
    await store.change(BY_HAND, first.id, { title: 'Pay the rent', description: 'Paid in cash' })
    await store.exchange()
    const kept = store.todo(first.id)
    await store.change(BY_HAND, id, { deadline: TODAY, title: 'Send', priority: 3 })
    await store.change(BY_HAND, id, { done: true })
    expect(store.todo(first.id)).toMatchObject({ title: 'Pay the rent', description: 'Paid in cash', priority: 3 })
    await store.change(BY_HAND, id, { done: false })
    expect(store.todo(id)).toMatchObject({ deadline: TODAY, done: false })
    expect(store.todo(first.id)).toEqual(kept)
  })
  test('one with no next date is simply done, and a rule it cannot read is refused', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every day for 1 time', '2026-11-14')
    await store.change(BY_HAND, id, { done: true })
    expect(store.todo(id)?.done).toBe(true)
    expect(copies()).toHaveLength(1)
    const twice = await add('every day for 2 times', null, TODAY)
    for (const done of [true, true, false]) await store.change(BY_HAND, twice, { done })
    expect(store.todo(twice)).toMatchObject({ deadline: '2026-11-15', done: false })
    const bad = await store.add(NO_LIST, { title: 'x', repeat: 'now and then' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(bad.error.message).toBe('repeat is a rule like "every 3 days" or "every! 10 days"')
  })
  test('ticked twice at once, a repeating todo leaves one done copy, and undone it leaves none', async () => {
    const alone = world(null)
    await alone.open(null)
    const own = await added(alone.store, { title: 'Water plants', repeat: 'every week', deadline: '2026-11-16' })
    await Promise.all([
      alone.store.change(BY_HAND, own.id, { done: true }),
      alone.store.change(BY_HAND, own.id, { done: true }),
    ])
    const done = () => alone.store.todos.filter((todo) => todo.title === 'Water plants' && todo.done)
    expect(done()).toHaveLength(1)
    expect(alone.store.todo(own.id)?.deadline).toBe('2026-11-23')
    await alone.store.change(BY_HAND, own.id, { done: false })
    expect(done()).toHaveLength(0)
    await alone.store.change(BY_HAND, own.id, { done: true })
    expect(done().map((todo) => todo.deadline)).toEqual(['2026-11-16'])
  })
  describe('ticked ahead on one device and late on another that had not heard', () => {
    const late = async () => {
      const server = new MemoryTodoServer()
      const [ahead, behind] = [world(server), world(server)]
      await ahead.open('u')
      await behind.open('u')
      const { id } = await added(ahead.store, { title: 'Pay rent', repeat: 'every day', deadline: TODAY })
      await ahead.store.exchange()
      await behind.store.exchange()
      for (let at = 0; at < 3; at += 1) await ahead.store.change(BY_HAND, id, { done: true })
      await behind.store.change(BY_HAND, id, { done: true })
      const met = async (...stores: TodoStore[]) => {
        for (const store of stores) await store.exchange()
      }
      return { id, met, ahead: ahead.store, behind: behind.store }
    }
    test('is open on no date that is done', async () => {
      const { id, met, ahead, behind } = await late()
      await met(ahead, behind, ahead, behind)
      for (const store of [ahead, behind]) {
        expect(store.todo(id)).toMatchObject({ done: false, deadline: '2026-11-17' })
        expect(store.todos.filter((one) => one.done)).toHaveLength(3)
      }
    })
    test.each([null, TODAY])('is done on its last date, done elsewhere, until undone: start %s', async (start) => {
      const server = new MemoryTodoServer()
      const [ahead, behind] = [world(server), world(server)]
      for (const one of [ahead, behind]) await one.open('u')
      const { id } = await added(ahead.store, { title: 'Pay', repeat: 'every day for 3 times', start, deadline: TODAY })
      for (const { store } of [ahead, behind]) await store.exchange()
      const tick = (store: TodoStore) => store.change(BY_HAND, id, { done: true })
      await tick(ahead.store)
      await tick(ahead.store)
      await tick(behind.store)
      await behind.store.change(BY_HAND, id, { start, deadline: TODAY })
      await tick(behind.store)
      expect(behind.store.todo(id)).toMatchObject({ deadline: '2026-11-15', repeat: 'every day for 1 time' })
      for (const { store } of [ahead, behind, ahead, behind]) await store.exchange()
      const doneAt = ahead.store.todo(`${id}-2026-11-15`)?.doneAt
      for (const { store } of [ahead, behind])
        expect(store.todo(id)).toMatchObject({ deadline: '2026-11-15', done: true, doneAt })
      for (const again of [1, 2]) {
        await behind.store.change(BY_HAND, id, { done: false })
        for (const { store } of [behind, ahead, behind, ahead]) await store.exchange()
        for (const { store } of [ahead, behind])
          expect(store.todo(id), `undone ${String(again)}`).toMatchObject({
            deadline: TODAY,
            done: false,
            doneAt: null,
          })
        if (again === 1) await tick(behind.store)
        for (const { store } of [behind, ahead, behind]) await store.exchange()
      }
    })
    test('comes back to the date of a tick that is undone after that', async () => {
      const { id, met, ahead, behind } = await late()
      await met(ahead, behind)
      await behind.change(BY_HAND, id, { done: false })
      await met(behind, ahead)
      for (const store of [ahead, behind]) {
        expect(store.todo(id)).toMatchObject({ done: false, deadline: TODAY })
        expect(store.todos.filter((one) => one.done).map((one) => one.deadline)).not.toContain(TODAY)
      }
    })
    test('stays on a date done before when a person puts it there, also by undo', async () => {
      const { id, met, behind } = await late()
      await met(behind)
      const again = { start: TODAY, deadline: TODAY, repeat: 'every week for 3 times' }
      await behind.change(BY_HAND, id, { ...again, done: false })
      await met(behind)
      expect(behind.todo(id)).toMatchObject(again)
      await behind.change(BY_HAND, id, { done: true })
      await behind.change(BY_HAND, id, { done: false })
      await met(behind)
      expect(behind.todo(id)).toMatchObject(again)
    })
    test('keeps what was changed since, though the account hears of it last', async () => {
      const { id, met, ahead, behind } = await late()
      await met(ahead)
      await ahead.change(BY_HAND, id, { repeat: 'every week', deadline: '2026-12-24' })
      await met(behind, behind, ahead, behind)
      for (const store of [ahead, behind]) {
        expect(store.todo(id)).toMatchObject({ repeat: 'every week', deadline: '2026-12-24' })
      }
    })
  })
  test('ticked while a change to its subtasks is still being written, it keeps that change', async () => {
    const disk = new HeldDisk()
    const { store, open } = world(null, new Map([['', disk]]))
    await open(null)
    const made = await added(store, {
      title: 'Pay rent',
      repeat: 'every month',
      deadline: '2026-11-15',
      subtasks: [{ id: 's', title: 'Log in', done: true }],
    })
    const id = made.id
    disk.holding = true
    const adding = store.change(BY_HAND, id, { subtasks: [...made.subtasks, { id: 't', title: 'Pay', done: false }] })
    const ticking = store.change(BY_HAND, id, { done: true })
    await vi.waitFor(() => expect(disk.waiting).toHaveLength(2))
    disk.holding = false
    while (disk.waiting.length) disk.waiting.shift()?.()
    await Promise.all([adding, ticking])
    expect(store.todo(id)).toMatchObject({ deadline: '2026-12-15', done: false })
    expect(store.todo(id)?.subtasks.map((one) => `${one.id}${one.done ? '+' : '-'}`)).toEqual(['s-', 't-'])
  })
  test('undone after a subtask was added, it keeps the subtask and gets back the ticks it had', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every week', '2026-11-02', '2026-11-04')
    await store.change(BY_HAND, id, { done: true })
    await store.change(BY_HAND, id, {
      subtasks: [...(store.todo(id)?.subtasks ?? []), { id: 't', title: 'Pay', done: false }],
    })
    await store.change(BY_HAND, id, { done: false })
    expect(store.todo(id)).toMatchObject({ start: '2026-11-02', deadline: '2026-11-04', done: false })
    expect(store.todo(id)?.subtasks).toEqual([
      { id: 's', title: 'Log in', done: true },
      { id: 't', title: 'Pay', done: false },
    ])
    expect(copies()).toHaveLength(0)
  })
  test('undone after more was changed, it keeps what was changed since and gets back the rest', async () => {
    const server = new MemoryTodoServer()
    const [here, there] = [world(server), world(server)]
    await here.open('u')
    await there.open('u')
    const made = await added(here.store, {
      title: 'Pay rent',
      repeat: 'every week for 3 times',
      start: '2026-11-02',
      deadline: '2026-11-04',
      subtasks: ['s', 't'].map((id) => ({ id, title: id, done: id === 's' })),
    })
    const { id, repeat } = made
    const met = async () => {
      for (const { store } of [here, there, here]) await store.exchange()
    }
    await here.store.change(BY_HAND, id, { done: true })
    await met()
    await there.store.change(BY_HAND, id, { deadline: '2026-12-24', title: 'Pay the rent' })
    await met()
    await here.store.change(BY_HAND, id, ({ subtasks }) => ({
      subtasks: subtasks.map((one) => ({ ...one, done: one.id === 't' })),
    }))
    await there.store.change(BY_HAND, id, { deadline: '2026-12-31' })
    await here.store.change(BY_HAND, id, { done: false })
    await met()
    for (const { store } of [here, there]) {
      expect(store.todos).toHaveLength(1)
      expect(store.todo(id)).toMatchObject({
        title: 'Pay the rent',
        start: '2026-11-02',
        deadline: '2026-12-31',
        repeat,
        subtasks: [
          { id: 's', title: 's', done: true },
          { id: 't', title: 't', done: true },
        ],
      })
    }
  })
  test('changed through an edit, it keeps every rule a patch keeps', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every month on the 1st', null, '2026-11-01')
    const moved = await store.change(BY_HAND, id, () => ({ done: true }))
    expect(moved.ok && moved.value).toMatchObject({ done: false, deadline: '2026-12-01' })
    expect(copies().map((one) => [one.deadline, typeof one.doneAt])).toEqual([['2026-11-01', 'number']])
    const before = store.todo(id)
    for (const edit of [
      () => ({ labels: Array.from({ length: 21 }, (_, at) => `l${String(at)}`) }),
      () => ({ startTime: '10:00' }),
      () => ({ repeat: 'now and then' }),
    ]) {
      expect((await store.change(BY_HAND, id, edit)).ok).toBe(false)
    }
    expect(store.todo(id)).toEqual(before)
  })
  test.each<TodoPatch>([
    { repeat: null },
    { repeat: 'every day' },
    { deadline: '2026-11-20' },
    { start: '2026-11-03', startTime: '10:00' },
    { deadline: null, start: null },
    { subtasks: [{ id: 'n', title: 'Pay', done: false }] },
    { title: 'Pay the rent', priority: 3 },
  ])('a change sent along with the tick counts as made just before it: %o', async (patch) => {
    const shown = async (...changes: TodoPatch[]) => {
      const { store, add } = await opened()
      const id = await add('every month', '2026-11-01', '2026-11-15')
      for (const change of changes) await store.change(BY_HAND, id, change)
      const seen = ({ created: _, doneAt: __, ...one }: Todo) => ({ ...one, id: one.id.replace(id, 'id') })
      return store.todos.map(seen).sort((one, other) => one.id.localeCompare(other.id))
    }
    expect(await shown({ ...patch, done: true })).toEqual(await shown(patch, { done: true }))
  })
  test('ticked, it shows its next date and its one done copy before the disk has the tick', async () => {
    const disk = new HeldDisk()
    const { store, open } = world(null, new Map([['', disk]]))
    await open(null)
    const made = await added(store, { title: 'Pay rent', repeat: 'every month', deadline: '2026-11-15' })
    disk.holding = true
    const ticking = store.change(BY_HAND, made.id, { done: true })
    await vi.waitFor(() => expect(disk.waiting).toHaveLength(1))
    expect(store.todo(made.id)).toMatchObject({ deadline: '2026-12-15', done: false })
    expect(store.todos.filter((one) => one.done).map((one) => one.deadline)).toEqual(['2026-11-15'])
    disk.holding = false
    disk.waiting.shift()?.()
    await ticking
  })
  test('a tick names the date it saw: delivered again after the todo moved on, it does nothing and says so', async () => {
    const { store, add, copies } = await opened()
    const id = await add('every month', null, '2026-11-15')
    const seen = occurrenceOf(store.todo(id) ?? { start: null, deadline: null })
    expect(seen).toBe('2026-11-15')
    expect((await store.change(BY_HAND, id, { done: true }, seen)).ok).toBe(true)
    const again = await store.change(BY_HAND, id, { done: true }, seen)
    expect(again.ok || again.error.kind).toBe('conflict')
    expect(store.todo(id)).toMatchObject({ deadline: '2026-12-15', done: false })
    expect(copies().map((one) => one.deadline)).toEqual(['2026-11-15'])
  })
  test('a tick for a date the todo no longer has says that it has no date now', async () => {
    const { store, add } = await opened()
    const id = await add('every month', null, '2026-11-15')
    await store.change(BY_HAND, id, { deadline: null })
    const stale = await store.change(BY_HAND, id, { done: true }, '2026-11-15')
    expect(stale.ok || stale.error.message).toBe('the todo has no date now, not the date this tick was for')
  })
  test('a shown todo carries its occurrence only when it repeats, and a tick reads back the date it named', () => {
    expect(occurrenceField(todo({ deadline: '2026-11-15' }))).toEqual({})
    expect(occurrenceField(todo({ deadline: '2026-11-15', start: '2026-11-10', repeat: 'every month' }))).toEqual({
      occurrence: '2026-11-15',
    })
    expect(occurrenceField(todo({ start: '2026-11-10', repeat: 'every month' }))).toEqual({ occurrence: '2026-11-10' })
    expect(occurrenceField(todo({ repeat: 'every week' }))).toEqual({ occurrence: '' })
    expect([undefined, '', '2026-11-15'].map(occurrenceSeen)).toEqual([undefined, null, '2026-11-15'])
  })
})
describe('a change made while the todos are still opening', () => {
  const openedLater = (disk: MemoryTodoDisk) => {
    let letGo: () => void = () => undefined
    const gate = new Promise<MemoryTodoDisk>((done) => (letGo = () => done(disk)))
    return { later: storeOn(disk, { openDisk: () => gate }), letGo: () => letGo() }
  }
  test('ready settles once the opening has, and the todos are listed then; never opened, it says not', async () => {
    const disk = new MemoryTodoDisk()
    const first = world(null, new Map([['', disk]]))
    await first.open(null)
    const made = await added(first.store, { title: 'Pay rent' })
    const { later, letGo } = openedLater(disk)
    expect(await world(null).store.ready()).toBe(false)
    void later.opened({ owner: null, server: null })
    const ready = later.ready().then((yes) => [yes, later.todo(made.id)?.title])
    letGo()
    expect(await ready).toEqual([true, 'Pay rent'])
  })
  test('waits for them, ticked, added, deleted, brought back or arranged, and is kept', async () => {
    const disk = new MemoryTodoDisk()
    const first = world(null, new Map([['', disk]]))
    await first.open(null)
    const made = await added(first.store, { title: 'Pay rent', repeat: 'every month', deadline: '2026-11-15' })
    const going = await added(first.store, { title: 'Sweep' })
    const back = await added(first.store, { title: 'Mop' })
    await first.store.remove(back.id)
    const { later, letGo } = openedLater(disk)
    const opening = later.opened({ owner: null, server: null })
    const ticking = later.change(BY_HAND, made.id, { done: true })
    const adding = later.add(NO_LIST, { title: 'Water plants' })
    const removing = later.remove(going.id)
    const restoring = later.restore(back.id)
    const arranging = later.arrange({ grouping: 'priority' })
    await vi.dynamicImportSettled()
    letGo()
    await opening
    const [ticked, watered, removed, restored] = await Promise.all([ticking, adding, removing, restoring, arranging])
    expect(ticked.ok && ticked.value).toMatchObject({ deadline: '2026-12-15', done: false })
    expect(watered.ok && watered.value.title).toBe('Water plants')
    expect([removed.ok, later.todo(going.id)]).toEqual([true, null])
    expect(restored.ok && restored.value.title).toBe('Mop')
    expect(later.board.grouping).toBe('priority')
  })
})
describe('tasks-model contract', () => {
  test('every todo link follows its note when the note or its folder moves or comes back, but not a move heard from elsewhere or into another space', async () => {
    const { store, open } = world(null)
    await open(null)
    const follow = followingMoves(store)
    const add = async (description: string) => {
      const made = await added(store, { title: 'Call Sam', description })
      return () => store.todo(made.id)?.description
    }
    const bare = await add('[[Plan]]\n[[Plan#Goals|the plan]]')
    const path = await add('[[Work/Plan]] and [[Work/Other]]')
    const other = await add('[[Plan]] too')
    const moved = (from: string, to: string, more: object = {}) =>
      follow({
        op: 'moved',
        from: `/s/home/${from}`,
        to: `/s/home/${to}`,
        kind: 'file',
        root: '/s/home',
        into: '/s/home',
        ...more,
      })
    await moved('Work/Plan.md', 'Work/Roadmap.md', { heard: true })
    expect(bare()).toBe('[[Plan]]\n[[Plan#Goals|the plan]]')
    await moved('Work/Plan.md', 'Work/Roadmap.md', { into: '/s/work' })
    expect(bare()).toBe('[[Plan]]\n[[Plan#Goals|the plan]]')
    await moved('Work/Plan.md', 'Work/Roadmap.md')
    expect(bare()).toBe('[[Roadmap]]\n[[Roadmap#Goals|the plan]]')
    expect(path()).toBe('[[Work/Roadmap]] and [[Work/Other]]')
    expect(other()).toBe('[[Roadmap]] too')
    await moved('Work', 'Projects', { kind: 'folder' })
    expect(path()).toBe('[[Projects/Roadmap]] and [[Projects/Other]]')
    expect(bare()).toBe('[[Roadmap]]\n[[Roadmap#Goals|the plan]]')
    await moved('Projects', 'Work', { kind: 'folder', heard: true, watched: true })
    await moved('Work/Roadmap.md', 'Work/Plan.md')
    expect(bare()).toBe('[[Plan]]\n[[Plan#Goals|the plan]]')
    expect(path()).toBe('[[Work/Plan]] and [[Work/Other]]')
  })
  test('a todo link follows its note without undoing a change to the description still being written', async () => {
    const disk = new HeldDisk()
    const { store, open } = world(null, new Map([['', disk]]))
    await open(null)
    const made = await added(store, { title: 'Call Sam', description: '[[Plan]]' })
    const id = made.id
    disk.holding = true
    const typing = store.change(BY_HAND, id, { description: '[[Plan]] and the budget' })
    await vi.waitFor(() => expect(disk.waiting).toHaveLength(1))
    const following = followingMoves(store)({
      op: 'moved',
      from: '/s/home/Plan.md',
      to: '/s/home/Roadmap.md',
      kind: 'file',
      root: '/s/home',
      into: '/s/home',
    })
    await vi.waitFor(() => expect(disk.waiting).toHaveLength(2))
    disk.holding = false
    while (disk.waiting.length) disk.waiting.shift()?.()
    await Promise.all([typing, following])
    expect(store.todo(id)?.description).toBe('[[Roadmap]] and the budget')
  })
  test('a write shows in the todos before the disk has it, and todos added at once each get their own place', async () => {
    const disk = new HeldDisk()
    const { store, open } = world(null, new Map([['', disk]]))
    await open(null)
    const made = await added(store, { title: 'Call Sam' })
    disk.holding = true
    const writing = store.change(BY_HAND, made.id, { title: 'Call Sam today' })
    await vi.waitFor(() => expect(disk.waiting).toHaveLength(1))
    expect(store.todo(made.id)?.title).toBe('Call Sam today')
    disk.holding = false
    disk.waiting.shift()?.()
    await writing
    const both = await Promise.all([store.add(NO_LIST, { title: 'a' }), store.add(NO_LIST, { title: 'b' })])
    const orders = both.map((one) => (one.ok ? one.value.order : null))
    expect(new Set(orders).size).toBe(2)
  })
  test('a todo already past the label limit takes a label off, as its chip does, but takes none more', async () => {
    const server = new MemoryTodoServer()
    const { store, open } = world(server)
    await open('u')
    const many = Array.from({ length: 25 }, (_, at) => `l${String(at)}`)
    const stamp = '000000001-0000-old'
    await server.forUser('u').push([
      {
        id: 't1',
        fields: { kind: 'todo', title: 'Pack', labels: many, done: false },
        stamps: { kind: stamp, title: stamp, labels: stamp, done: stamp },
      },
    ])
    await store.exchange()
    expect(store.todo('t1')?.labels).toHaveLength(25)
    const off = await store.change(BY_HAND, 't1', (now) => ({ labels: now.labels.filter((one) => one !== 'l0') }))
    expect(off.ok).toBe(true)
    expect(store.todo('t1')?.labels).toEqual(many.slice(1))
    const more = await store.change(BY_HAND, 't1', (now) => ({ labels: [...now.labels, 'one more'] }))
    expect(more.ok || more.error.message).toBe('a todo has at most 20 labels')
    const spaced = `${'x'.repeat(30)}  ${'y'.repeat(30)}`
    await server.forUser('u').push([
      {
        id: 't2',
        fields: { kind: 'todo', title: 'Old', labels: [spaced], done: false },
        stamps: { kind: stamp, title: stamp, labels: stamp, done: stamp },
      },
    ])
    await store.exchange()
    const added = await store.change(BY_HAND, 't2', (now) => ({ labels: [...now.labels, 'short'] }))
    expect(added.ok || added.error.message).toBe(true)
  })
  test('a new todo has no space and nothing else set, and its record holds no space field', async () => {
    const { store, open, disks } = world(null)
    await open(null)
    const made = await added(store, { title: '  Buy milk ' })
    expect(Object.keys(made)).not.toContain('space')
    const record = (await disks.get('')?.items())?.find((one) => one.id === made.id)
    expect(Object.keys(record?.fields ?? {})).not.toContain('space')
    expect(made).toMatchObject({
      title: 'Buy milk',
      labels: [],
      start: null,
      startTime: null,
      deadline: null,
      deadlineTime: null,
      priority: 0,
      done: false,
      subtasks: [],
    })
    expect(store.todos).toHaveLength(1)
  })
  test('a todo refuses an empty title, a bad day, a priority outside 0 to 3 and too many labels', async () => {
    const { store, open } = world(null)
    await open(null)
    expect((await store.add(NO_LIST, { title: '   ' })).ok).toBe(false)
    for (const deadline of ['14.11.2026', '2026-02-30'])
      expect((await store.add(NO_LIST, { title: 'x', deadline })).ok).toBe(false)
    expect((await store.add(NO_LIST, { title: 'x', priority: 7 as 1 })).ok).toBe(false)
    const many = Array.from({ length: LIMITS.labels + 1 }, (_, i) => `l${i}`)
    expect((await store.add(NO_LIST, { title: 'x', labels: many })).ok).toBe(false)
    expect(store.todos).toHaveLength(0)
  })
  test('subtasks hold a title and a done state only, at most the limit, blanks dropped', async () => {
    const { store, open } = world(null)
    await open(null)
    const made = await added(store, { title: 'Trip' })
    const kept = await store.change(BY_HAND, made.id, {
      subtasks: [
        { id: 's1', title: 'Book', done: false },
        { id: 's2', title: '   ', done: false },
        { id: 's3', title: 'Pack', done: true },
      ],
    })
    expect(kept.ok && kept.value.subtasks).toEqual([
      { id: 's1', title: 'Book', done: false },
      { id: 's3', title: 'Pack', done: true },
    ])
    const tooMany = Array.from({ length: LIMITS.subtasks + 1 }, (_, i) => ({
      id: `s${i}`,
      title: `step ${i}`,
      done: false,
    }))
    expect((await store.change(BY_HAND, made.id, { subtasks: tooMany })).ok).toBe(false)
  })
  test('an old todo record that names a space keeps that field through an update, though the todo has none', async () => {
    const { store, open, disks } = world(null)
    await open(null)
    const made = await added(store, { title: 'Old one' })
    const disk = disks.get('')
    const held = (await disk?.items())?.find((one) => one.id === made.id)
    if (!disk || !held) throw new Error('no record')
    const spaced = {
      ...held,
      fields: { ...held.fields, space: 'home' },
      stamps: { ...held.stamps, space: held.stamps.title ?? '' },
    }
    await disk.put([spaced], () => spaced)
    const later = world(null, disks)
    await later.open(null)
    expect(Object.keys(later.store.todo(made.id) ?? {})).not.toContain('space')
    await later.store.change(BY_HAND, made.id, { title: 'Old one, renamed' })
    const after = (await disk.items()).find((one) => one.id === made.id)
    expect(after?.fields.space).toBe('home')
    expect(after?.fields.title).toBe('Old one, renamed')
  })
  test('a label exists only while a shown todo carries it', () => {
    const all = [
      todo({ id: 'a', labels: ['errand', 'Urgent'] }),
      todo({ id: 'b', labels: ['meeting'] }),
      todo({ id: 'c', labels: ['old'], done: true, doneAt: NOON - 86_400_000 * 3 }),
    ]
    expect(labelsOf(pickedTodos(all, { label: null }))).toEqual(['errand', 'meeting', 'Urgent'])
    expect(shownTodos(all, { label: 'meeting', now: `${TODAY}T12:00` }).map((t) => t.id)).toEqual(['b'])
  })
  test('a todo with a start date after today stays out of the way until that day', () => {
    const all = [
      todo({ id: 'later', start: '2026-11-15' }),
      todo({ id: 'now', start: '2026-11-14' }),
      todo({ id: 'past', start: '2026-01-01' }),
      todo({ id: 'none' }),
    ]
    const shown = (now: string) => shownTodos(all, { label: null, now }).map((t) => t.id)
    expect(shown(`${TODAY}T00:00`)).toEqual(['now', 'past', 'none'])
    expect(shown(`${TODAY}T23:59`)).toEqual(['now', 'past', 'none'])
    expect(shown('2026-11-15T00:00')).toEqual(['later', 'now', 'past', 'none'])
  })
  test('a start with a time keeps the todo out of the way until that minute', () => {
    const all = [todo({ start: TODAY, startTime: '13:00' })]
    expect(shownTodos(all, { label: null, now: `${TODAY}T12:59` })).toEqual([])
    expect(shownTodos(all, { label: null, now: `${TODAY}T13:00` })).toEqual(all)
  })
  test('deadlines sort by their time, and one without a time comes last on its day', () => {
    const all = [
      todo({ id: 'next', deadline: '2026-11-15', deadlineTime: '08:00' }),
      todo({ id: 'day', deadline: TODAY, priority: 3 }),
      todo({ id: 'late', deadline: TODAY, deadlineTime: '18:30' }),
      todo({ id: 'early', deadline: TODAY, deadlineTime: '09:05' }),
    ]
    expect(sortedTodos(all, 'deadline').map((t) => t.id)).toEqual(['early', 'late', 'day', 'next'])
  })
  test('a done todo stays out unless done ones are asked for or it is kept a moment', () => {
    const all = [
      todo({ id: 'today', done: true, doneAt: NOON }),
      todo({ id: 'yesterday', done: true, doneAt: NOON - 86_400_000 }),
      todo({ id: 'open' }),
      todo({ id: 'later', start: '2099-01-01' }),
    ]
    const filter = { label: null, now: momentOf(NOON) }
    expect(shownTodos(all, filter).map((t) => t.id)).toEqual(['open'])
    expect(shownTodos(all, { ...filter, keep: ['today'] }).map((t) => t.id)).toEqual(['today', 'open'])
    expect(shownTodos(all, { ...filter, done: true }).map((t) => t.id)).toEqual(['today', 'yesterday', 'open'])
  })
  test('sorting is exactly deadline, priority, recently added, title and manual, done todos last unless kept where they stood', () => {
    expect([...SORTS]).toEqual(['deadline', 'priority', 'added', 'title', 'manual'])
    const all = [
      todo({ id: 'p1d2', title: 'buy milk', priority: 1, deadline: '2026-12-02', order: 3, created: 20 }),
      todo({ id: 'p3dn', title: 'Call mum', priority: 3, deadline: null, order: 1, created: 30 }),
      todo({ id: 'p0d1', title: 'answer mail', priority: 0, deadline: '2026-12-01', order: 2, created: 10 }),
      todo({ id: 'done', title: 'Archive', priority: 3, deadline: '2026-11-01', order: 0, created: 40, done: true }),
    ]
    const ids = (sort: (typeof SORTS)[number]) => sortedTodos(all, sort).map((t) => t.id)
    expect(ids('deadline')).toEqual(['p0d1', 'p1d2', 'p3dn', 'done'])
    expect(ids('priority')).toEqual(['p3dn', 'p1d2', 'p0d1', 'done'])
    expect(ids('manual')).toEqual(['p3dn', 'p0d1', 'p1d2', 'done'])
    expect(ids('added')).toEqual(['p3dn', 'p1d2', 'p0d1', 'done'])
    expect(ids('title')).toEqual(['p0d1', 'p1d2', 'p3dn', 'done'])
    expect(sortedTodos(all, 'deadline', ['done']).map((t) => t.id)).toEqual(['done', 'p0d1', 'p1d2', 'p3dn'])
  })
  test('grouping by label puts a todo in every label it carries and the unlabeled last', () => {
    const all = [todo({ id: 'a', labels: ['work', 'calls'] }), todo({ id: 'b', labels: ['calls'] }), todo({ id: 'c' })]
    expect(columnsOf(all, 'label', momentOf()).map((one) => [one.key, one.todos.map((t) => t.id)])).toEqual([
      ['calls', ['a', 'b']],
      ['work', ['a']],
      ['', ['c']],
    ])
  })
  test('todos are per user: another user sees none of them, and signed-out todos are carried into the account', async () => {
    const server = new MemoryTodoServer()
    const alice = world(server)
    await alice.open('alice')
    await alice.store.add(NO_LIST, { title: 'Mine' })
    const bob = world(server)
    await bob.open('bob')
    await bob.store.exchange()
    expect(bob.store.todos).toHaveLength(0)
    const guest = world(server)
    await guest.open(null)
    await guest.store.add(NO_LIST, { title: 'Before signing in' })
    await guest.open('carol')
    await guest.store.exchange()
    expect(guest.store.todos.map((t) => t.title)).toEqual(['Before signing in'])
    const carol = world(server)
    await carol.open('carol')
    await carol.store.exchange()
    expect(carol.store.todos.map((t) => t.title)).toEqual(['Before signing in'])
  })
  test('items of another kind on the same account are not todos', async () => {
    const server = new MemoryTodoServer()
    await server.forUser('user-3').push([
      {
        id: 'old1',
        fields: { text: '- [ ] old inbox line' },
        stamps: { text: '000000001-0000-x' },
      },
    ])
    const one = world(server)
    await one.open('user-3')
    await one.store.exchange()
    expect(one.store.todos).toHaveLength(0)
  })
  test('an exchange is whole only once the account has nothing more, and is broken off when the account says so and stands still (lxorb/orden-issues#3412)', async () => {
    const real = new MemoryTodoServer().forUser('u')
    const one = storeOn(new MemoryTodoDisk())
    await one.opened({ owner: 'u', server: real })
    for (let at = 0; at < 60; at += 1) await added(one, { title: `todo ${String(at)}` })
    await one.exchange()
    const slow: TodoServer = {
      push: (changes) => real.push(changes),
      pull: async (since) => {
        const got = await real.pull(since)
        const items = got?.items.slice(0, 1) ?? []
        return got && { items, cursor: items[0]?.seq ?? got.cursor, more: got.items.length > 1 }
      },
    }
    const two = storeOn(new MemoryTodoDisk())
    await two.opened({ owner: 'u', server: slow })
    expect(await two.exchange()).toBe(true)
    expect(two.todos).toHaveLength(60)
    const still = storeOn(new MemoryTodoDisk())
    await still.opened({
      owner: 'u',
      server: { ...slow, pull: () => Promise.resolve({ items: [], cursor: 0, more: true }) },
    })
    expect(await still.exchange()).toBe(false)
  })
  test('a change to the board writes only the fields it names, so it never undoes one changed on another device or just before', async () => {
    const server = new MemoryTodoServer()
    const real = server.forUser('u')
    const paged = new PagedServer(real)
    const [one, two] = [storeOn(new MemoryTodoDisk()), storeOn(new MemoryTodoDisk())]
    await one.opened({ owner: 'u', server: real })
    await two.opened({ owner: 'u', server: paged })
    await one.arrange({ grouping: 'priority' })
    await one.exchange()
    await two.arrange({ columns: { deadline: ['later'] } })
    paged.paging = true
    const pulling = two.exchange()
    await vi.waitFor(() => expect(paged.pages).toBe(2))
    expect(two.board.grouping).toBe('priority')
    const first = two.arrange({ columns: { label: ['x', ''] } })
    await two.arrange({ done: true })
    await first
    paged.open()
    await pulling
    await two.exchange()
    await one.exchange()
    expect(paged.sent).toEqual([['deadline'], ['done', 'label']])
    for (const board of [one.board, two.board]) {
      expect(board).toMatchObject({ grouping: 'priority', done: true })
      expect(board.columns).toEqual({ label: ['x', ''], deadline: ['later'], priority: [] })
    }
  })
  test('an edit of the labels or subtasks reads the todo as it is held when written, so it never undoes one added on another device or just before', async () => {
    const server = new MemoryTodoServer()
    const real = server.forUser('u')
    const paged = new PagedServer(real)
    const [one, two] = [storeOn(new MemoryTodoDisk()), storeOn(new MemoryTodoDisk())]
    await one.opened({ owner: 'u', server: real })
    await two.opened({ owner: 'u', server: paged })
    const made = await added(one, {
      title: 'Pack',
      labels: ['home'],
      subtasks: [
        { id: 'a', title: 'bag', done: false },
        { id: 'b', title: 'map', done: false },
      ],
    })
    const id = made.id
    await one.exchange()
    await two.exchange()
    await one.change(BY_HAND, id, (now) => ({
      labels: [...now.labels, 'far'],
      subtasks: [...now.subtasks, { id: 'c', title: 'tent', done: false }],
    }))
    await one.exchange()
    paged.paging = true
    const pulling = two.exchange()
    await vi.waitFor(() => expect(paged.pages).toBe(2))
    expect(two.todo(id)?.labels).toEqual(['home', 'far'])
    const tick = (subtask: string) => (now: Todo) => ({
      subtasks: now.subtasks.map((one) => (one.id === subtask ? { ...one, done: true } : one)),
    })
    await Promise.all([
      two.change(BY_HAND, id, (now) => ({ labels: [...now.labels, 'work'] })),
      two.change(BY_HAND, id, tick('a')),
      two.change(BY_HAND, id, tick('c')),
      two.change(BY_HAND, id, (now) => ({ labels: now.labels.filter((one) => one !== 'home') })),
    ])
    paged.open()
    await pulling
    await two.exchange()
    await one.exchange()
    for (const device of [one, two]) {
      expect(device.todo(id)?.labels).toEqual(['far', 'work'])
      expect(device.todo(id)?.subtasks.map((one) => `${one.id}${one.done ? '+' : '-'}`)).toEqual(['a+', 'b-', 'c+'])
    }
  })
  test('what a store holds of a todo never goes back to an older copy, whenever the disk answers or another window says it wrote', async () => {
    const held = new HeldDisk()
    const { waiting } = held
    const plain: TodoDisk = {
      items: () => held.items(),
      put: (changes, step) => MemoryTodoDisk.prototype.put.call(held, changes, step),
      sending: () => held.sending(),
      alone: (work) => held.alone(work),
      cursor: () => held.cursor(),
      drop: (items) => held.drop(items),
      follow: (read) => held.follow(read),
      close: () => undefined,
    }
    const one = storeOn(held)
    const two = storeOn(plain)
    await one.opened({ owner: null, server: null })
    await two.opened({ owner: null, server: null })
    const made = await added(one, {
      title: 'Pack',
      subtasks: ['a', 'b', 'c', 'd'].map((id) => ({ id, title: id, done: false })),
    })
    const id = made.id
    await vi.waitFor(() => expect(two.todo(id)).not.toBeNull())
    const tick = (subtask: string) => (now: Todo) => ({
      subtasks: now.subtasks.map((one) => (one.id === subtask ? { ...one, done: true } : one)),
    })
    held.holding = true
    const first = one.change(BY_HAND, id, tick('a'))
    const second = one.change(BY_HAND, id, tick('b'))
    await vi.waitFor(() => expect(waiting).toHaveLength(2))
    waiting.shift()?.()
    await first
    const third = one.change(BY_HAND, id, tick('c'))
    await vi.waitFor(() => expect(waiting).toHaveLength(2))
    await two.change(BY_HAND, id, (now) => ({ labels: [...now.labels, 'x'] }))
    await vi.waitFor(() => expect(one.todo(id)?.labels).toEqual(['x']))
    const fourth = one.change(BY_HAND, id, tick('d'))
    held.holding = false
    while (waiting.length) waiting.shift()?.()
    await Promise.all([second, third, fourth])
    await vi.waitFor(() => expect(waiting).toHaveLength(0))
    await vi.waitFor(() => expect(two.todo(id)?.subtasks).toEqual(one.todo(id)?.subtasks))
    for (const window of [one, two]) {
      expect(window.todo(id)?.labels).toEqual(['x'])
      expect(window.todo(id)?.subtasks.map((one) => `${one.id}${one.done ? '+' : '-'}`)).toEqual([
        'a+',
        'b+',
        'c+',
        'd+',
      ])
    }
  })
})
test.each([true, false])(
  'the words two devices write into one todo end the same on both, whole and once, in every order of writing, sending and lost answers, an account that merges: %s',
  async (merges) => {
    const ways = ['write', 'sync', 'lost answer', 'write while sending', 'write while asking'] as const
    const steps = [0, 1].flatMap((who) => ways.map((way) => ({ who, way })))
    const walks = [1, 2, 3].reduce(
      (all) => all.flatMap((walk) => steps.map((step) => [...walk, step])),
      [...steps.filter(({ who }) => who === 0).map((step) => [step])],
    )
    for (const walk of walks) {
      const account = new MemoryTodoServer().forUser('u')
      let tick = 0
      let words = 0
      const devices = [0, 1].map(
        (late) => new TodoRecords(new MemoryTodoDisk(), () => NOON - late * 5_000 + (tick += 1)),
      )
      const write = async (device: TodoRecords | undefined) => {
        const { title, description } = device?.fieldsOf('t') ?? {}
        const word = `w${String((words += 1))}`
        const fields = { title: `${String(title)} ${word}`, description: `${String(description)}\n${word}` }
        await device?.change([{ id: 't', fields }], null)
      }
      const exchange = async (device: TodoRecords | undefined, way: (typeof ways)[number]) => {
        const during = async <T>(when: typeof way, asked: Promise<T>) => {
          const said = await asked
          if (way !== when) return said
          way = 'sync'
          await write(device)
          return said
        }
        await device?.exchange({
          push: async (sent) => {
            const changes = merges ? sent : sent.map(({ id, fields, stamps }) => ({ id, fields, stamps }))
            return (await during('write while sending', account.push(changes))) && way !== 'lost answer'
          },
          pull: (since) => during('write while asking', account.pull(since)),
        })
      }
      await devices[0]?.change([{ id: 't', fields: { title: 'Pack', description: 'Pack' } }], null)
      for (const one of devices) await exchange(one, 'sync')
      for (const { who, way } of walk) await (way === 'write' ? write(devices[who]) : exchange(devices[who], way))
      for (const one of [...devices, ...devices]) await exchange(one, 'sync')
      const said = devices.map((one) => one.fieldsOf('t'))
      const on = walk.map(({ who, way }) => `${String(who)} ${way}`).join(', ')
      expect(said[1], on).toEqual(said[0])
      const all = ['Pack', ...Array.from({ length: words }, (_, at) => `w${String(at + 1)}`)].sort()
      const held = ['title', 'description'].map((key) => String(said[0]?.[key]).split(/\s+/).sort())
      if (merges) expect(held, on).toEqual([all, all])
    }
  },
)
test('a field is unsent until the account has its value, whichever page of the account comes first', () => {
  const page = (at: string) => ({ id: 'a', fields: { repeat: at }, stamps: { repeat: at } })
  const pages = ['1', '2', '3'].map(page)
  const starts: (Kept | undefined)[] = [undefined, written(undefined, page('2')), pulled(undefined, page('2'))]
  for (const start of starts) {
    for (const one of pages) {
      for (const two of pages) {
        const both = pulled(pulled(start, one), two)
        expect(both).toEqual(pulled(pulled(start, two), one))
        const last = [start ? '2' : '', one.fields.repeat, two.fields.repeat].sort().at(-1)
        const told = start?.dirty.length === 0 || [one, two].some((it) => it.fields.repeat === last)
        expect([both.fields.repeat, both.dirty]).toEqual([last, told ? [] : ['repeat']])
      }
    }
  }
})
test('an answer that comes late to one window leaves alone what another window has sent since', async () => {
  const accounts = new MemoryTodoServer()
  const server = accounts.forUser('u')
  const disk = new MemoryTodoDisk()
  const [one, two] = [new TodoRecords(disk, () => 1), new TodoRecords(disk, () => 1)]
  const typed = (title: string) => one.change([{ id: 'a', fields: { title } }], null)
  await typed('Pack')
  await one.exchange(server)
  await typed('Pack milk')
  const answers: (() => void)[] = []
  const push: TodoServer['push'] = async (changes) => {
    const said = await server.push(changes)
    if (!answers.length) await new Promise<void>((done) => answers.push(done))
    return said
  }
  const late = two.exchange({ ...server, push })
  await vi.waitFor(() => expect(answers).toHaveLength(1))
  expect(await one.exchange(server)).toBe(true)
  await typed('Pack milk bread')
  accounts.down = true
  expect(await one.exchange(server)).toBe(false)
  accounts.down = false
  answers[0]?.()
  expect(await late).toBe(true)
  expect((await server.pull(0))?.items.map((item) => item.fields.title)).toEqual(['Pack milk bread'])
})
test('words typed into a done copy stay when the same occurrence is ticked again, on this device or another', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const [one, two] = [storeOn(new MemoryTodoDisk()), storeOn(new MemoryTodoDisk())]
  await one.opened({ owner: 'u', server })
  const { id } = await added(one, { title: 'Water', deadline: '2026-11-14', repeat: 'every day' })
  await one.exchange()
  await two.opened({ owner: 'u', server })
  await two.exchange()
  for (const store of [one, two]) {
    expect((await store.change(BY_HAND, id, { done: true })).ok).toBe(true)
    if (store === one) await one.change(BY_HAND, `${id}-2026-11-14`, { description: 'The fern too' })
  }
  await one.change(BY_HAND, id, { deadline: '2026-11-14' })
  await one.change(BY_HAND, id, { done: true })
  expect(one.todo(`${id}-2026-11-14`)?.description).toBe('The fern too')
  for (const store of [one, two, one]) await store.exchange()
  const notes = [one, two].map((store) => store.todo(`${id}-2026-11-14`)?.description)
  expect(notes).toEqual(['The fern too', 'The fern too'])
})
test('words typed and not sent before a tick stay in the done copy another device made first', async () => {
  const server = new MemoryTodoServer().forUser('u')
  const [one, two] = [storeOn(new MemoryTodoDisk()), storeOn(new MemoryTodoDisk())]
  await one.opened({ owner: 'u', server })
  const { id } = await added(one, { title: 'Water', deadline: '2026-11-14', repeat: 'every day' })
  await one.exchange()
  await two.opened({ owner: 'u', server })
  await two.exchange()
  await one.change(BY_HAND, id, { description: 'The fern too' })
  for (const store of [one, two]) await store.change(BY_HAND, id, { done: true })
  for (const store of [two, one, two]) await store.exchange()
  const notes = [one, two].map((store) => store.todo(`${id}-2026-11-14`)?.description)
  expect(notes).toEqual(['The fern too', 'The fern too'])
})
describe('a tick in a window that has not heard of another', () => {
  const opened = async () => {
    const disk = new MemoryTodoDisk()
    const [app, other] = [storeOn(disk), storeOn(disk)]
    const follow = vi.spyOn(disk, 'follow')
    follow.mockImplementationOnce((read) => new MemoryTodoDisk().follow(read))
    for (const store of [app, other]) await store.opened({ owner: null, server: null })
    const { id } = await added(app, { title: 'Water', deadline: '2026-11-14', repeat: 'every day' })
    return { app, other, id, copy: `${id}-2026-11-14` }
  }
  test('of a todo that was deleted there takes nothing back once the todo is restored', async () => {
    const { app, other, id } = await opened()
    await other.remove(id)
    expect((await app.change(BY_HAND, id, { done: true })).ok).toBe(false)
    expect((await app.restore(id)).ok).toBe(true)
    await app.change(BY_HAND, id, { done: false })
    expect(app.todo(id)).toMatchObject({ title: 'Water', done: false })
  })
  test('over a done copy that was changed there gives that change back when it is undone', async () => {
    const { app, other, id, copy } = await opened()
    await app.change(BY_HAND, id, { done: true })
    await app.change(BY_HAND, id, { deadline: '2026-11-14' })
    await other.change(BY_HAND, copy, { priority: 3 })
    expect(app.todo(copy)?.priority).toBe(0)
    for (const done of [true, false]) await app.change(BY_HAND, id, { done })
    expect(app.todo(copy)?.priority).toBe(3)
  })
})
