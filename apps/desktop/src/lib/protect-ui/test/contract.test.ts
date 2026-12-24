import { expect, test, vi } from 'vitest'
import { lockAllEntry, loadLockScreen, protectEntries } from '../src/api'

const open = vi.hoisted(() => ({ any: false }))
vi.mock('../../protect/src/api', async (actual) => ({
  ...(await actual<object>()),
  unlocks: {
    get any() {
      return open.any
    },
    lockAll: () => (open.any = false),
  },
}))

test('locking everything is offered only while something is open', () => {
  expect(lockAllEntry()).toEqual([])
  open.any = true
  const [row] = lockAllEntry()
  expect(row?.label).toBe('Lock protected items')
  row?.run()
  expect(lockAllEntry()).toEqual([])
})
test('no file offers no rows, and the lock screen loads through its door', async () => {
  expect(protectEntries(null)).toEqual([])
  expect((await loadLockScreen()).default).toBeDefined()
})
