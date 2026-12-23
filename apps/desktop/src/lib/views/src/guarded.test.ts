import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { readBase } from '@orden/bases'
import { beforeEach, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const theirs = new SpaceRoles()

const { LiveView } = await import('./live.svelte')
const { guardedAt } = await import('../../rows/src/api')
const withPattern = (pattern: string) =>
  readBase(`formulas:\n  f: ${pattern}.matches(note.x)\nviews:\n  - type: table\n    name: T\n`)
const risky = withPattern('/(a+)+$/')
const fine = withPattern('/^(foo|bar)+$/')
const PATH = '/space/A.base'
beforeEach(() => {
  theirs.clear()
})
async function opened(base: typeof risky, from: { path: string | null; stranger?: boolean }) {
  const live = new LiveView({
    ...from,
    scope: null,
    load: () => Promise.resolve(base),
    change: () => Promise.resolve(false),
  })
  await live.reload()
  return { failed: live.failed, guarded: live.base?.guarded }
}
test('a base of the reader runs as it is, unmarked, until its space is shared', () => {
  expect(guardedAt(risky, PATH)).toBe(risky)
  expect(guardedAt(risky, null)).toBe(risky)
  expect(guardedAt(fine, PATH)?.guarded).toBeUndefined()
  theirs.share('/space')
  expect(guardedAt(fine, PATH)?.guarded).toBe(true)
  expect(guardedAt(fine, PATH)).toBe(guardedAt(fine, PATH))
})
test('a view of a shared base opens marked, and not at all with a pattern that could freeze the app', async () => {
  theirs.share('/space')
  expect(await opened(fine, { path: PATH })).toEqual({ failed: false, guarded: true })
  expect(await opened(risky, { path: PATH })).toEqual({ failed: true, guarded: undefined })
})
test('nor does a fence in a file somebody shared on its own, which has no path', async () => {
  expect(await opened(fine, { path: null, stranger: true })).toEqual({ failed: false, guarded: true })
  expect(await opened(risky, { path: null, stranger: true })).toEqual({ failed: true, guarded: undefined })
})
