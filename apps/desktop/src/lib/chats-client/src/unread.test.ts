import { describe, expect, test, vi } from 'vitest'
import { MemoryCache } from './cache'
import { Counts } from './counts'
import { chatRow } from './test-account'
import { unreadIn } from './unread'

test('a count the device could not read keeps its last value until it is read (lxorb/orden-issues#3030)', async () => {
  const cache = new MemoryCache()
  const read = vi.spyOn(cache, 'unread').mockResolvedValue(2)
  const row = chatRow('c', { lastSeq: 9 })
  const drawn: number[] = []
  const draw = () => void drawn.push(counts.unread(row))
  const counts = new Counts(cache, { row: () => row, me: () => 'user:ana', hidden: () => new Set(), draw })
  counts.again('c')
  await vi.waitFor(() => expect(drawn).toEqual([2]))
  read.mockRejectedValueOnce(new Error('disk busy')).mockResolvedValue(3)
  counts.again('c')
  await vi.waitFor(() => expect(drawn).toEqual([2, 3]), 5000)
})
const NOW = 1_000
const chat = (root: string | null, unread: number, mutedUntil: number | null = null) => ({ root, unread, mutedUntil })
describe('the unread count of a space (#2273)', () => {
  test('adds its chats, leaving out muted ones and the chats of other spaces', () => {
    const list = [
      chat('/spaces/Lab', 3),
      chat('/spaces/Lab', 2, NOW + 1),
      chat('/spaces/Lab', 1, NOW - 1),
      chat('/spaces/Home', 7),
      chat(null, 5),
    ]
    expect(unreadIn(list, '/spaces/Lab', NOW)).toBe(4)
    expect(unreadIn(list, '/spaces/Home', NOW)).toBe(7)
    expect(unreadIn(list, '/spaces/Empty', NOW)).toBe(0)
  })
})
