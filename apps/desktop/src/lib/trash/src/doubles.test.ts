import { describe, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'

vi.mock('../../workspace/src/api', () => ({ workspace: { spaces: [] } }))
const store = vi.hoisted(() => ({ remoteIdFor: () => null }))
vi.mock('../../sync-store/src/api', () => ({ sync: store }))
serveSyncStore(store)
const { doublesOf } = await import('./doubles')
type Item = Parameters<typeof doublesOf>[0][number]
describe('a device’s trash entry the account holds too', () => {
  const item = (id: string, from: string, deletedAt: number, kind: Item['kind'] = 'note', arrived = true): Item => ({
    id,
    ref: id,
    kind,
    name: from.split('/').pop() ?? from,
    detail: '',
    deletedAt,
    purgeAt: deletedAt + 1,
    source: 'device',
    from,
    ...(arrived ? { arrived } : {}),
  })
  const account = [{ spaceId: 'sp1', path: 'Journal/2026-10-20.md', deletedAt: 1000 }]
  const rootOf = (id: string) => (id === 'sp1' ? '/home/Notes' : null)
  test('is the same note at the same place, gone from here after the account had it', () => {
    expect(doublesOf([item('d1', '/home/Notes/Journal/2026-10-20.md', 5000)], account, rootOf)).toEqual(['d1'])
  })
  test('is not a note deleted here before the account’s went, which is the reader’s own', () => {
    expect(doublesOf([item('d1', '/home/Notes/Journal/2026-10-20.md', 500)], account, rootOf)).toEqual([])
  })
  test('is not a note the reader deleted here, even at the same place after the account’s went', () => {
    expect(doublesOf([item('d1', '/home/Notes/Journal/2026-10-20.md', 5000, 'note', false)], account, rootOf)).toEqual(
      [],
    )
  })
  test('is not anything at another place, a folder, or a space this device does not hold', () => {
    expect(
      doublesOf(
        [
          item('d1', '/home/Notes/Journal/2026-10-21.md', 5000),
          item('d2', '/home/Notes/Journal/2026-10-20.md', 5000, 'folder'),
        ],
        account,
        rootOf,
      ),
    ).toEqual([])
    expect(doublesOf([item('d1', '/home/Notes/Journal/2026-10-20.md', 5000)], account, () => null)).toEqual([])
  })
})
