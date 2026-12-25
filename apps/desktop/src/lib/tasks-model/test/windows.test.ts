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
  const was = await disk.items()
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
  await expect(change).rejects.toThrow('unread')
  expect(await exchanged).toBe(true)
  expect((await server.pull(0))?.items).toMatchObject([
    { id: 'a', fields: { title: 'Rent', description: 'Ask first' } },
  ])
  const now = was.map((one) => ({ ...one, dirty: [] }))
  expect([await disk.items(), app.fieldsOf('a')?.title, app.fieldsOf('copy')]).toEqual([now, 'Rent', null])
})
