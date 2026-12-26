import { providePort } from '@orden/contracts'
import { describe, expect, test } from 'vitest'

let unchanged = false
const seen = [['C:\\Spaces\\Uni\\Plan.md', 't']] as const
providePort('backend.web', {
  invoke: <T>(command: string, args?: Record<string, unknown>) =>
    Promise.resolve((command === 'drop_space' && args?.look === seen ? unchanged : null) as T),
})
const { dropSpace } = await import('./space-changes')
const { leaveSpaces, leftBy } = await import('../../left-spaces/src/api')
describe('a space dropped for good', () => {
  test('goes though another account no longer sees it, and stays with its mark while something in it changed', async () => {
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
    expect(await dropSpace(ws as never, uni.root, seen)).toBeNull()
    expect([ws.heldSpaces, leftBy(uni.root)]).toEqual([[uni], 'alice'])
    unchanged = true
    const gone = await dropSpace(ws as never, uni.root, seen)
    expect([ws.heldSpaces, leftBy(uni.root)]).toEqual([[uni], 'alice'])
    await gone?.()
    expect(ws.heldSpaces).toEqual([])
    expect([marked[0], leftBy(uni.root)]).toEqual(['alice', null])
  })
})
