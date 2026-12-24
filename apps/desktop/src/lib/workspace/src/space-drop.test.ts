import { describe, expect, test, vi } from 'vitest'

let unchanged = false
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    return Promise.resolve(command === 'drop_space' && args?.since === 7 ? unchanged : null)
  },
}))
vi.stubGlobal('localStorage', (await import('../../../../test/disk')).memoryStorage())
const { dropSpace } = await import('./space-changes')
const { leaveSpaces, leftBy } = await import('../../left-spaces/src/api')
describe('a space dropped for good', () => {
  test('goes though another account no longer sees it, and stays with its mark while something in it is newer', async () => {
    const uni = { id: 'uni', name: 'Uni', root: 'C:\\Spaces\\Uni' }
    const ws = {
      spaces: [],
      heldSpaces: [uni],
      changeSpaces(make: (all: (typeof uni)[]) => (typeof uni)[]) {
        marked.push(leftBy(uni.root))
        ws.heldSpaces = make(ws.heldSpaces)
      },
      activeSpaceId: null,
      tabs: [],
      tree: null,
      setsRead: undefined,
      archivedSpaces: { has: () => false, set: () => false },
      fileGone: () => Promise.resolve(),
      persist: () => undefined,
    }
    const marked: (string | null)[] = []
    leaveSpaces('alice', [uni.root])
    await dropSpace(ws as never, uni.root, 7)
    expect([ws.heldSpaces, leftBy(uni.root)]).toEqual([[uni], 'alice'])
    unchanged = true
    await dropSpace(ws as never, uni.root, 7)
    expect(ws.heldSpaces).toEqual([])
    expect([marked[0], leftBy(uni.root)]).toEqual(['alice', null])
  })
})
