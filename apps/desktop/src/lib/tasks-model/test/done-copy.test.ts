import { InboxWriter } from '@orden/sync-core'
import { expect, test } from 'vitest'
import { BY_HAND, type TodoStore } from '../src/api'
import { added, MemoryTodoDisk, MemoryTodoServer, storeOn } from './fakes'

const DAY = '2026-11-14'
const SLOW = Date.parse('2026-11-01T12:00:00')
const LATER = Date.parse('2026-11-14T18:00:00')
async function two(clock?: () => number) {
  const server = new MemoryTodoServer().forUser('u')
  const [one, other] = [storeOn(new MemoryTodoDisk()), storeOn(new MemoryTodoDisk(), clock && { now: clock })]
  await one.opened({ owner: 'u', server })
  const { id } = await added(one, { title: 'Water', deadline: DAY, repeat: 'every day' })
  await one.exchange()
  await other.opened({ owner: 'u', server })
  await other.exchange()
  const copy = `${id}-${DAY}`
  const tick = (store: TodoStore, done = true) => store.change(BY_HAND, id, { done })
  const again = async (store: TodoStore, title: string) => {
    await store.change(BY_HAND, id, { deadline: DAY, title })
    await tick(store)
  }
  const says = (store: TodoStore, of: string, description: string) => store.change(BY_HAND, of, { description })
  const settled = async () => {
    for (const store of [one, other, one, other, one]) await store.exchange()
    expect(one.todos).toEqual(other.todos)
    return one.todo(copy)
  }
  return { server, one, other, id, copy, tick, again, says, settled }
}
test('words the todo and its done copy have in common stand once, though both were typed into since the tick', async () => {
  const { one, id, copy, tick, again, says, settled } = await two()
  await says(one, id, 'fern')
  await tick(one)
  await says(one, copy, 'fern rose')
  await says(one, id, 'fern lily palm')
  await again(one, 'Water')
  expect((await settled())?.description).toBe('fern rose')
})
test('a done copy says what the todo said at its last tick, whatever was undone or ticked before, until somebody types into it, and again once it was deleted', async () => {
  const { one, id, copy, tick, again } = await two()
  const said = (title: string) => expect(one.todo(copy)?.title).toBe(title)
  await tick(one)
  await tick(one, false)
  await one.change(BY_HAND, id, { title: 'after an undo' })
  await tick(one)
  said('after an undo')
  await again(one, 'after the day was set back')
  said('after the day was set back')
  await again(one, 'after the day was set back')
  await tick(one, false)
  await again(one, 'after a tick that changed nothing was undone')
  said('after a tick that changed nothing was undone')
  await one.exchange()
  await again(one, 'after it was sent')
  said('after it was sent')
  await one.change(BY_HAND, copy, { title: 'typed here' })
  for (const title of ['again', 'and again']) {
    await again(one, title)
    said('typed here')
  }
  await tick(one, false)
  said('typed here')
  await tick(one)
  said('typed here')
  await one.remove(copy)
  await again(one, 'after the copy was deleted')
  said('after the copy was deleted')
})
test.each([
  ['clocks that agree', undefined],
  ['a clock two weeks behind', () => SLOW],
])(
  'two devices that ticked the same day apart show one title, and a tick or words after that win: %s',
  async (_, clock) => {
    const { one, other, copy, again, settled } = await two(clock)
    await again(one, 'Water the fern')
    await again(other, 'Water the rose')
    await other.exchange()
    expect(['Water the fern', 'Water the rose']).toContain((await settled())?.title)
    await again(one, 'Water both')
    expect((await settled())?.title).toBe('Water both')
    await other.change(BY_HAND, copy, { title: 'Watered both' })
    await again(one, 'Water none')
    await again(one, 'Water all')
    expect((await settled())?.title).toMatch(/^Watered (both|all)$/)
  },
)
test('words deleted from a done copy stay deleted, and nothing is added to it, when a device that has not heard of it ticks the day again later', async () => {
  const { one, other, id, copy, again, says, settled } = await two(() => LATER)
  await says(one, id, 'fern rose')
  await again(one, 'Water')
  await settled()
  await says(one, copy, 'fern')
  await says(other, id, 'fern rose lily')
  await again(other, 'Water')
  await one.exchange()
  expect((await settled())?.description).toBe('fern')
})
test('words two devices typed into a done copy both had just ticked apart all stay', async () => {
  const { one, other, id, copy, tick, says, settled } = await two()
  await says(one, id, 'fern')
  await settled()
  for (const [store, words] of [
    [one, 'fern rose'],
    [other, 'fern lily'],
  ] as const) {
    await tick(store)
    await says(store, copy, words)
  }
  const words = (await settled())?.description.split(' ')
  expect(words?.sort()).toEqual(['fern', 'lily', 'rose'])
})
test('a done copy that an older app ticks as well keeps the words typed into it, and takes those of the last tick', async () => {
  const { server, one, id, copy, tick, again, says, settled } = await two()
  const older = async () => {
    await one.exchange()
    const items = (await server.pull(0))?.items ?? []
    const [todo, held] = [id, copy].map((of) => items.find((item) => item.id === of))
    const fields = { ...todo?.fields, done: true, repeat: null, gone: false }
    const over = Object.keys(fields).map((key) => held?.stamps[key])
    const stamp = new InboxWriter(() => SLOW).stamp(over)
    const base = { title: String(todo?.fields.title), description: String(todo?.fields.description) }
    const stamps = Object.fromEntries(Object.keys(fields).map((key) => [key, stamp]))
    await server.push([{ id: copy, fields, stamps, base }])
    return settled()
  }
  await tick(one)
  await older()
  await again(one, 'Water the fern')
  expect((await settled())?.title).toBe('Water the fern')
  await says(one, copy, 'typed here')
  expect((await older())?.description).toBe('typed here')
  await again(one, 'Water the rose')
  expect(await settled()).toMatchObject({ title: 'Water the rose', description: 'typed here' })
})
