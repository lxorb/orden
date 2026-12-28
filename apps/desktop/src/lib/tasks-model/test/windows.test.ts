import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { fakeLocks } from '../../../../test/fake-locks'
import type { StoreWorld, TodoServer } from '../src/api'
import { MemoryTodoServer } from './fakes'

type Disk = Awaited<ReturnType<StoreWorld['openDisk']>>
async function windowOf(over: (disk: Disk) => Partial<Disk> = () => ({}), server: TodoServer | null = null) {
  vi.resetModules()
  const [{ NO_LIST, TodoStore }, { openTodoDisk }] = await Promise.all([import('../src/api'), import('../src/disk')])
  const openDisk = async (owner: string | null) => {
    const disk = await openTodoDisk(owner)
    return { ...disk, ...over(disk) }
  }
  const store = new TodoStore({ started: () => Promise.resolve(), openDisk, now: Date.now })
  await store.opened({ owner: null, server })
  await store.exchange()
  return { store, add: (title: string) => store.add(NO_LIST, { title }) }
}
test('each todo added in one window is shown in the other', async () => {
  const [one, two] = [await windowOf(), await windowOf()]
  for (const title of ['Water', 'Mail', 'Bread']) {
    expect((await one.add(title)).ok).toBe(true)
    await vi.waitFor(() => expect(two.store.todos.map((todo) => todo.title)).toContain(title))
  }
})
test('a judged change is judged on what the disk holds, not on what this window last read, and lands whole or not at all', async () => {
  const { store: person, add } = await windowOf()
  const made = await add('Rent')
  if (!made.ok) throw new Error('not added')
  const { id } = made.value
  await person.change('by hand', id, { deadline: '2099-11-15', repeat: 'every month' })
  const server = new MemoryTodoServer().forUser('u')
  const many = person.todos.length
  let gate = Promise.resolve()
  const waiting: (() => void)[] = []
  const { store: app } = await windowOf(
    (disk) => ({
      put: (...sent) => gate.then(() => disk.put(...sent)),
      follow: (read) => ({ look: () => read().then(() => undefined), stop: () => undefined }),
    }),
    server,
  )
  await person.change('by hand', id, { description: 'Ask first' })
  gate = new Promise((done) => waiting.push(done))
  const agent = { unread: ({ description }: { description: string }) => (description ? 'unread' : null) }
  const change = app.change(agent, id, { title: 'Pay', done: true })
  await vi.waitFor(() => expect([app.todo(id)?.title, app.todos.length]).toEqual(['Pay', many + 1]))
  const exchanged = app.exchange()
  const next = app.change('by hand', id, { priority: 2 })
  const sent = async () => (await server.pull(0))?.items.find((one) => one.id === id)?.fields
  await vi.waitFor(async () => expect(await sent()).toMatchObject({ title: 'Rent', description: 'Ask first' }))
  for (const opens of waiting) opens()
  expect(await change).toMatchObject({ ok: false, error: { kind: 'refused', message: 'unread' } })
  expect([(await next).ok, await exchanged, await app.exchange()]).toEqual([true, true, true])
  const kept = { title: 'Rent', description: 'Ask first', priority: 2, deadline: '2099-11-15' }
  expect(await sent()).toMatchObject(kept)
  expect((await server.pull(0))?.items).toHaveLength(many)
  const { store: later } = await windowOf()
  for (const one of [app, later]) expect([one.todo(id), one.todos.length]).toMatchObject([kept, many])
})
test('changes an agent sends at once each start from the one before', async () => {
  const { store, add } = await windowOf()
  const made = await add('Labelled')
  if (!made.ok) throw new Error('not added')
  const labels = ['home', 'money', 'soon']
  const agent = { unread: () => null }
  await Promise.all(
    labels.map((one) => store.change(agent, made.value.id, (now) => ({ labels: [...now.labels, one] }))),
  )
  expect(store.todo(made.value.id)?.labels).toEqual(labels)
})
test('two windows of one account exchange one after the other', async () => {
  vi.stubGlobal('navigator', { locks: fakeLocks() })
  const disks: Disk[] = []
  const keep = (disk: Disk) => {
    disks.push(disk)
    return {}
  }
  for (const over of [keep, keep]) await windowOf(over)
  const seen: string[] = []
  const both = disks.map((disk, at) =>
    disk.alone(async () => {
      seen.push(`${String(at)} in`)
      await disk.cursor()
      seen.push(`${String(at)} out`)
    }),
  )
  await Promise.all(both)
  expect(seen).toEqual(['0 in', '0 out', '1 in', '1 out'])
  vi.unstubAllGlobals()
})
test('a todo asked for again under its id stays as the disk has it, changed or deleted by a window this one has not heard', async () => {
  const { store: late } = await windowOf(() => ({
    follow: (read) => ({ look: () => read().then(() => undefined), stop: () => undefined }),
  }))
  const { store: person } = await windowOf()
  const asks = (store: typeof late, id: string) => store.add(null, { title: 'Buy milk' }, id)
  for (const id of ['asked-1', 'asked-2']) expect((await asks(person, id)).ok).toBe(true)
  await person.change('by hand', 'asked-1', { title: 'Buy oat milk', done: true })
  await person.remove('asked-2')
  expect(await asks(late, 'asked-1')).toMatchObject({ ok: true, value: { title: 'Buy oat milk', done: true } })
  expect(await asks(late, 'asked-2')).toMatchObject({ ok: false, error: { kind: 'missing' } })
  const { store: later } = await windowOf()
  expect([later.todo('asked-1')?.title, later.todo('asked-2')]).toEqual(['Buy oat milk', null])
})
