import { beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({ focused: 0, editable: true }))
vi.mock('../../page-lock/src/api', () => ({ pageLock: { lock: () => undefined } }))
vi.mock('../../panes/src/api', () => ({
  views: {
    of: () => ({ contentDOM: { isContentEditable: world.editable }, focus: () => (world.focused += 1) }),
  },
}))
vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
  run()
  return 0
})
const { caretBack, lockKeeping } = await import('./focus-back')

const PLAN = '/s/Plan.md'
beforeEach(() => {
  world.focused = 0
  world.editable = true
})
test('a page locked while writing in it takes the caret back once, when it is unlocked (lxorb/orden-issues#1961)', async () => {
  lockKeeping(PLAN, true)
  await caretBack(PLAN, 'p1')
  await caretBack(PLAN, 'p1')
  expect(world.focused).toBe(1)
})
test('a page locked while the caret was elsewhere, or an editor still read-only, takes no focus', async () => {
  lockKeeping(PLAN, true)
  lockKeeping(PLAN, false)
  await caretBack(PLAN, 'p1')
  world.editable = false
  await caretBack(PLAN, 'p1', true)
  expect(world.focused).toBe(0)
})
