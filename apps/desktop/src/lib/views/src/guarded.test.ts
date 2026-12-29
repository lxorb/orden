import { SpaceRoles } from '../../../../test/roles'
import { readBase } from '@orden/bases'
import { HERE, type Into } from '@orden/contracts'
import { beforeEach, expect, test } from 'vitest'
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
async function opened(base: typeof risky, from: Into) {
  const live = new LiveView({
    from,
    scope: null,
    load: () => Promise.resolve(base),
    change: () => Promise.resolve(false),
  })
  await live.reload()
  return { failed: live.failed, guarded: live.base?.guarded }
}
test('a base of the reader runs as it is, unmarked, until its space is shared', () => {
  expect(guardedAt(risky, PATH)).toBe(risky)
  expect(guardedAt(risky, HERE)).toBe(risky)
  expect(guardedAt(fine, PATH)?.guarded).toBeUndefined()
  theirs.share('/space')
  expect(guardedAt(fine, PATH)?.guarded).toBe(true)
  expect(guardedAt(fine, PATH)).toBe(guardedAt(fine, PATH))
})
test('a view of a shared base opens marked, and not at all with a pattern that could freeze the app', async () => {
  theirs.share('/space')
  expect(await opened(fine, PATH)).toEqual({ failed: false, guarded: true })
  expect(await opened(risky, PATH)).toEqual({ failed: true, guarded: undefined })
})
test('a view that is open when its space is shared is marked from then on, and closed with such a pattern', async () => {
  const views = [fine, risky].map((base) => {
    const load = () => Promise.resolve(base)
    return new LiveView({ from: PATH, scope: null, load, change: () => Promise.resolve(false) })
  })
  for (const live of views) await live.reload()
  expect(views.map((live) => [live.failed, live.base?.guarded])).toEqual(Array(2).fill([false, undefined]))
  theirs.share('/space')
  expect(views.map((live) => [live.failed, live.base?.guarded])).toEqual([
    [false, true],
    [true, undefined],
  ])
})
test('nor does a fence in a file somebody shared on its own, which has no path', async () => {
  const note = { shared: 'theirs', vault: false }
  expect(await opened(fine, note)).toEqual({ failed: false, guarded: true })
  expect(await opened(risky, note)).toEqual({ failed: true, guarded: undefined })
})
