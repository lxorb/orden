import { inboxStamp } from '@orden/sync-core'
import { expect, test } from 'vitest'
import { BY_HAND, NO_LIST, type TodoStore } from '../src/api'
import { added, MemoryTodoDisk, MemoryTodoServer, storeOn } from './fakes'

const NOON = Date.parse('2026-11-14T12:00:00')
function device(server: MemoryTodoServer) {
  const store = storeOn(new MemoryTodoDisk())
  return { store, open: () => store.opened({ owner: 'u', server: server.forUser('u') }) }
}
test('a todo changed on a device whose clock is behind keeps the change over one stamped later by the account', async () => {
  const server = new MemoryTodoServer()
  const ahead = NOON + 5 * 60_000
  const stamp = inboxStamp(ahead, 0, 'mcp')
  await server.forUser('u').push([
    {
      id: 'tclaude',
      fields: { kind: 'todo', title: 'Call Ann', done: false, priority: 0 },
      stamps: { kind: stamp, title: stamp, done: stamp, priority: stamp },
    },
  ])
  const laptop = device(server)
  await laptop.open()
  await laptop.store.exchange()
  expect(laptop.store.todo('tclaude')?.done).toBe(false)
  const ticked = await laptop.store.change(BY_HAND, 'tclaude', { done: true, priority: 3 })
  expect(ticked.ok && ticked.value).toMatchObject({ done: true, priority: 3 })
  await laptop.store.exchange()
  const phone = device(server)
  await phone.open()
  await phone.store.exchange()
  expect(phone.store.todo('tclaude')).toMatchObject({ done: true, priority: 3 })
})
test('two windows of one device that change a todo in the same instant end with the words of both', async () => {
  const server = new MemoryTodoServer()
  const windows = [0, 1].map(() => storeOn(new MemoryTodoDisk(), { now: () => NOON }))
  for (const one of windows) await one.opened({ owner: 'u', server: server.forUser('u') })
  const [first, second] = windows as [TodoStore, TodoStore]
  const { id } = await added(first, { title: 'Call' })
  await first.exchange()
  await second.exchange()
  await first.change(BY_HAND, id, { title: 'Call Ann' })
  await second.change(BY_HAND, id, { title: 'Call Ben' })
  for (const one of [first, second, first]) await one.exchange()
  expect([first, second].map((one) => one.todo(id)?.title)).toEqual(['Call Ben Ann', 'Call Ben Ann'])
})
test('two devices apart under one stamp of an older app are the same again once the todo travels', async () => {
  const stamp = inboxStamp(NOON, 0, 'phone')
  const saying = (title: string) => ({
    id: 'tapart',
    fields: { kind: 'todo', title, done: false },
    stamps: { kind: stamp, title: stamp, done: stamp },
  })
  for (const [here, there] of [
    ['Call Ann', 'Call Ben'],
    ['Call Ben', 'Call Ann'],
  ] as const) {
    const server = new MemoryTodoServer()
    await server.forUser('u').push([saying(there)])
    const disk = new MemoryTodoDisk()
    await disk.put([saying(here)], (_was, one) => ({ ...one, dirty: [], base: {}, sent: null }), 1)
    const openDisk = (owner: string | null) => Promise.resolve(owner === null ? new MemoryTodoDisk() : disk)
    const [laptop, phone] = [storeOn(disk, { openDisk }), storeOn(new MemoryTodoDisk())]
    for (const one of [laptop, phone]) {
      await one.opened({ owner: 'u', server: server.forUser('u') })
      await one.exchange()
    }
    await phone.change(BY_HAND, 'tapart', { done: true })
    for (const one of [phone, laptop, laptop, phone]) await one.exchange()
    expect([laptop, phone].map((one) => one.todo('tapart')?.title)).toEqual(['Call Ben', 'Call Ben'])
  }
})
test('a todo changed over a stamp from a clock far ahead does not carry that clock into the stamps of other todos', async () => {
  const server = new MemoryTodoServer()
  const ahead = inboxStamp(NOON + 365 * 86_400_000, 0, 'other')
  await server.forUser('u').push([
    {
      id: 'tahead',
      fields: { kind: 'todo', title: 'From the future', done: false },
      stamps: { kind: ahead, title: ahead, done: ahead },
    },
  ])
  const laptop = device(server)
  await laptop.open()
  await laptop.store.exchange()
  await laptop.store.change(BY_HAND, 'tahead', { done: true })
  const made = await added(laptop.store, { title: 'Today' })
  await laptop.store.exchange()
  const stampOf = (id: string, key: string) =>
    server
      .forUser('u')
      .pull(0)
      .then((page) => page?.items.find((one) => one.id === id)?.stamps[key] ?? '')
  expect(await stampOf('tahead', 'done')).not.toBe(ahead)
  expect((await stampOf(made.id, 'title')) < ahead).toBe(true)
})
test('a todo too long for one change to the account is refused instead of staying on this device only, and one that fits reaches the other device', async () => {
  const server = new MemoryTodoServer()
  const laptop = device(server)
  await laptop.open()
  const long = await laptop.store.add(NO_LIST, { title: 'Trip', description: 'ü'.repeat(8000) })
  expect(long.ok).toBe(false)
  const made = await added(laptop.store, { title: 'Trip', description: 'u'.repeat(8000) })
  const subtasks = Array.from({ length: 50 }, (_, at) => ({
    id: `s${at}`,
    title: 'step "quoted" '.repeat(30),
    done: false,
  }))
  expect((await laptop.store.change(BY_HAND, made.id, { subtasks })).ok).toBe(false)
  await laptop.store.exchange()
  const phone = device(server)
  await phone.open()
  await phone.store.exchange()
  expect(phone.store.todos.map((one) => one.description.length)).toEqual([8000])
})
