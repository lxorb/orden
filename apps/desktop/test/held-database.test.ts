import 'fake-indexeddb/auto'
import { describe, expect, test } from 'vitest'
import { readFaces, writeFace } from '../src/lib/overview/src/faces'
import { padDisk } from '../src/lib/scratchpad/src/disk'
import { openTimeDisk } from '../src/lib/time/src/disk'

function deletedElsewhere(name: string): Promise<'gone' | 'stuck'> {
  return Promise.race([
    new Promise<'gone' | 'stuck'>((resolve) => {
      const request = indexedDB.deleteDatabase(name)
      request.onsuccess = () => resolve('gone')
      request.onerror = () => resolve('stuck')
    }),
    new Promise<'stuck'>((resolve) => setTimeout(() => resolve('stuck'), 2000)),
  ])
}
describe('a store of the browser that another tab deletes', () => {
  test('is the scratchpad’s own, which still keeps and reads', async () => {
    const disk = padDisk()
    await disk.keep({ a: 1 })
    expect(await deletedElsewhere('orden-pad')).toBe('gone')
    await disk.keep({ b: 2 })
    expect(await disk.read('b')).toBe(2)
  })
  test('is the time records’ own, which still keep and read', async () => {
    const disk = await openTimeDisk('held-time')
    await disk.put([], (_, row) => row, { since: 0, cursor: 1 })
    expect(await deletedElsewhere('orden-time:held-time')).toBe('gone')
    const row = { kind: 'span', id: 'a', value: { start: 1 }, seq: 1, own: null, at: 1 } as const
    await disk.put([row], (_, one) => one, { since: 0, cursor: 2 })
    expect(await disk.cursor()).toBe(2)
    expect((await disk.rows()).map((row) => row.id)).toEqual(['a'])
    disk.close()
  })
  test('is the overview’s pictures, which another tab is not kept waiting on', async () => {
    const face = { html: '<p>a</p>', shot: null, w: 1, h: 1, at: 1 }
    await writeFace('note:/a.md', face)
    expect(await deletedElsewhere('orden-overview-faces')).toBe('gone')
    await writeFace('note:/b.md', face)
    expect((await readFaces()).map(([name]) => name)).toEqual(['note:/b.md'])
  })
})
