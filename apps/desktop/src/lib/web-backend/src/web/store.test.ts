import 'fake-indexeddb/auto'
import { describe, expect, test, vi } from 'vitest'
import { windows } from '../../../platform/src/api'
import { type Held, meta, mountRows, rowsAt, type Rows } from './store'

const own = rowsAt('/')
const put = async (path: string, held: Held) => own.swap(path, (await own.at(path)) ?? null, held, true)
const words = (path: string, content: string) => put(path, { content })
test('a whole store is read in slices of a bounded size, in order, stopping at the one that came back short', async () => {
  const notes = Array.from({ length: 1003 }, (_, at) => `/Big/note-${String(at).padStart(5, '0')}.md`)
  await Promise.all(['/Bigger/one.md', ...notes].map((path) => words(path, 'x')))
  const read = vi.spyOn(IDBObjectStore.prototype, 'getAll')
  const paths = ['/Big/.keep', ...notes]
  expect((await own.stats('/Big')).map((row) => row.path)).toEqual(paths)
  expect(read.mock.calls.map(([, most]) => most)).toEqual([500, 500, 500])
  expect((await own.stats()).map((row) => row.path)).toEqual([...paths, '/Bigger/.keep', '/Bigger/one.md'])
  read.mockRestore()
  await own.drop('/Bigger/one.md', paths, { content: 'x' })
})
describe('a file written over', () => {
  test('keeps the day it was made', async () => {
    await words('/s/plane.canvas', '{}')
    await own.stamp('/s/plane.canvas', 200, 100)
    await words('/s/plane.canvas', '[]')
    expect(await own.at('/s/plane.canvas')).toMatchObject({ content: '[]', created: 100 })
    expect((await own.stats()).find((row) => row.path === '/s/plane.canvas')).toMatchObject({ created: 100, size: 2 })
  })
  test('raises the version of the store and rings, and the bell says neither the path nor what is in it', async () => {
    const listening = new BroadcastChannel('orden:windows')
    const rung = vi.fn()
    listening.onmessage = ({ data }: MessageEvent<{ kind: string }>) => {
      if (data.kind === 'rows') rung(data)
    }
    const was = await own.version()
    await words('/s/note.md', '# words')
    expect(await own.version()).not.toBe(was)
    await vi.waitFor(() => expect(rung).toHaveBeenCalledExactlyOnceWith({ kind: 'rows', from: windows.me }))
    listening.close()
  })
})
test('the listing holds a note, a picture and a folder of either, and not a name they only begin', async () => {
  await words('/h/Plan.md', '# Plan')
  await put('/h/Pics/shot.png', { data: 'AAAA' })
  for (const path of ['/h/Plan.md', '/h/Pics/shot.png', '/h/Pics', '/h']) expect(await own.holds(path)).toBe(true)
  for (const path of ['/h/Plan', '/h/Pic', '/h/Gone.md']) expect(await own.holds(path)).toBe(false)
})
test('rows mounted at a folder keep what is at or under it, and nothing else', () => {
  const kept = {} as Rows
  const away = mountRows('/Kept', kept)
  expect(['/Kept', '/Kept/a.md', '/Kept two/a.md', '/a.md'].map((path) => rowsAt(path) === kept)).toEqual([
    true,
    true,
    false,
    false,
  ])
  away()
  expect(rowsAt('/Kept')).toBe(own)
})
describe('the notes kept in this browser', () => {
  test('let another tab delete or upgrade their store, and carry on with it afterwards', async () => {
    await words('/t/kept.md', '# kept')
    await new Promise((done) => (indexedDB.deleteDatabase('orden').onsuccess = done))
    expect(await own.at('/t/kept.md')).toBeUndefined()
    await words('/t/kept.md', '# again')
    expect(await own.at('/t/kept.md')).toMatchObject({ content: '# again' })
  })
  test('open their store again when the browser lets the old connection go', async () => {
    await words('/t/lost.md', '# lost')
    const lost = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
      throw new DOMException('The database connection is closing.', 'InvalidStateError')
    })
    expect(await own.at('/t/lost.md')).toMatchObject({ content: '# lost' })
    expect(lost).toHaveBeenCalledTimes(2)
    lost.mockRestore()
  })
  test('are answered once the transaction is over, so a window stuck right after holds no store (#2074)', async () => {
    const opened = Object.getOwnPropertyDescriptor(IDBDatabase.prototype, 'transaction')?.value as (
      ...args: Parameters<IDBDatabase['transaction']>
    ) => IDBTransaction
    const over: boolean[] = []
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args
    ) {
      const transaction = opened.apply(this, args)
      const at = over.push(false) - 1
      transaction.addEventListener('complete', () => (over[at] = true))
      return transaction
    })
    await meta.get('nothing')
    await own.at('/Nothing.md')
    spy.mockRestore()
    expect(over).toEqual([true, true])
  })
})
