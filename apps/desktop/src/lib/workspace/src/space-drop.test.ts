import { describe, expect, test, vi } from 'vitest'

const purged: string[] = []
const deleted: unknown[] = []
let reads = true
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (command === 'delete_space') deleted.push(args?.path)
    if (command === 'list_trash') {
      if (!reads) return Promise.reject(new Error('could not read the trash'))
      return Promise.resolve([
        { id: 'root', from: 'C:\\Spaces\\Uni' },
        { id: 'inside', from: 'C:\\Spaces\\Uni\\Notes\\a.md' },
        { id: 'beside', from: 'C:\\Spaces\\University\\b.md' },
        { id: 'elsewhere', from: 'C:\\Spaces\\Home\\c.md' },
      ])
    }
    if (command === 'purge_trash') purged.push(...(args?.ids as string[]))
    return Promise.resolve(null)
  },
}))
vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
const { dropSpace } = await import('./space-changes')
describe('a space dropped for good', () => {
  test('goes with what was deleted inside it, and not at all while the trash cannot be read', async () => {
    const uni = { id: 'uni', name: 'Uni', root: 'C:\\Spaces\\Uni' }
    const ws = {
      spaces: [uni],
      changeSpaces(make: (all: (typeof uni)[]) => (typeof uni)[]) {
        ws.spaces = make(ws.spaces)
      },
      activeSpaceId: null,
      tabs: [],
      tree: null,
      setsRead: undefined,
      archivedSpaces: { has: () => false, set: () => false },
      fileGone: () => Promise.resolve(),
      persist: () => undefined,
    }
    reads = false
    await expect(dropSpace(ws as never, 'uni')).rejects.toThrow('could not read the trash')
    expect(deleted).toEqual([])
    reads = true
    await dropSpace(ws as never, 'uni')
    expect(purged.sort()).toEqual(['inside', 'root'])
    expect(ws.spaces).toEqual([])
  })
})
