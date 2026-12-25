import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'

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
  await app.change([{ id: 'a', fields: { title: 'Rent', description: '' } }])
  await person.load()
  await person.change([{ id: 'a', fields: { description: 'Ask first' } }])
  const was = await disk.items()
  const change = app.change(
    [
      { id: 'copy', fields: { title: 'Pay' } },
      { id: 'a', fields: { title: 'Pay' } },
    ],
    false,
    (held, item) => {
      if (item.id === 'a' && held?.fields.description !== '') throw new Error('unread')
    },
  )
  expect(app.fieldsOf('a')?.title).toBe('Rent')
  await expect(change).rejects.toThrow('unread')
  expect([await disk.items(), app.fieldsOf('a')?.title, app.fieldsOf('copy')]).toEqual([was, 'Rent', null])
})
