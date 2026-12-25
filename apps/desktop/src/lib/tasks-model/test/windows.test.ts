import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { MemoryTodoServer } from './fakes'

async function windowOf() {
  vi.resetModules()
  const [{ NO_LIST, TodoStore }, { openTodoDisk }] = await Promise.all([import('../src/api'), import('../src/disk')])
  const store = new TodoStore({ started: () => Promise.resolve(), openDisk: openTodoDisk, now: Date.now })
  await store.opened({ owner: null, server: null })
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
  const [{ openTodoDisk }, { TodoRecords }] = await Promise.all([import('../src/disk'), import('../src/records')])
  const disk = await openTodoDisk('judged')
  const [app, person] = [new TodoRecords(disk, Date.now), new TodoRecords(disk, Date.now)]
  await app.change([{ id: 'a', fields: { title: 'Rent', description: '' } }], null)
  await person.load()
  await person.change([{ id: 'a', fields: { description: 'Ask first' } }], null)
  const change = app.change(
    [
      { id: 'copy', fields: { title: 'Pay' } },
      { id: 'a', fields: { title: 'Pay' } },
    ],
    (held, item) => {
      if (item.id === 'a' && held?.fields.description !== '') throw new Error('unread')
    },
  )
  expect(app.fieldsOf('a')?.title).toBe('Pay')
  const server = new MemoryTodoServer().forUser('u')
  const exchanged = app.exchange(server)
  const next = app.change([{ id: 'a', fields: { priority: 2 } }], null)
  await expect(change).rejects.toThrow('unread')
  await next
  expect([await exchanged, await app.exchange(server)]).toEqual([true, true])
  const fields = { title: 'Rent', description: 'Ask first', priority: 2 }
  for (const items of [await disk.items(), (await server.pull(0))?.items]) {
    expect(items?.map((one) => [one.id, one.fields])).toEqual([['a', fields]])
  }
  expect([app.fieldsOf('a'), app.fieldsOf('copy')]).toEqual([fields, null])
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
