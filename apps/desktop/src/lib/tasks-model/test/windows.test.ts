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
