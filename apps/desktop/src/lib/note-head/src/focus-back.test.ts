import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  locked: new Set<string>(),
  answer: true,
  focused: 0,
  hasFocus: false,
  editable: true,
}))
vi.mock('../../page-lock/src/api', () => ({
  pageLock: {
    lock: (path: string) => world.locked.add(path),
    unlock: (path: string) => {
      if (!world.answer) return Promise.resolve(false)
      world.locked.delete(path)
      return Promise.resolve(true)
    },
  },
}))
vi.mock('../../panes/src/api', () => ({
  views: {
    of: () => ({
      get hasFocus() {
        return world.hasFocus
      },
      contentDOM: {
        get isContentEditable() {
          return world.editable
        },
      },
      focus: () => (world.focused += 1),
    }),
  },
}))
vi.stubGlobal('requestAnimationFrame', (run: () => void) => {
  run()
  return 0
})
const { lockKeeping, menuLeft, typedIn, unlockKeeping } = await import('./focus-back')

beforeEach(() => {
  world.locked.clear()
  world.answer = true
  world.focused = 0
  world.hasFocus = false
  world.editable = true
})
describe('locking from the note head (lxorb/orden-issues#1961)', () => {
  test('a page locked while writing in it takes the caret back when unlocked from the Locked chip', async () => {
    world.hasFocus = true
    lockKeeping('/s/Plan.md', typedIn('p1'))
    expect(world.locked.has('/s/Plan.md')).toBe(true)
    await unlockKeeping('/s/Plan.md', 'p1')
    expect(world.locked.has('/s/Plan.md')).toBe(false)
    expect(world.focused).toBe(1)
  })
  test('a page locked while the caret was elsewhere leaves the focus alone when unlocked', async () => {
    lockKeeping('/s/Plan.md', typedIn('p1'))
    await unlockKeeping('/s/Plan.md', 'p1')
    expect(world.focused).toBe(0)
  })
  test('an unlock declined, or an editor still read-only, takes no focus', async () => {
    lockKeeping('/s/Plan.md', true)
    world.answer = false
    await unlockKeeping('/s/Plan.md', 'p1', { ask: true })
    expect(world.focused).toBe(0)
    world.answer = true
    world.editable = false
    await unlockKeeping('/s/Plan.md', 'p1')
    expect(world.focused).toBe(0)
  })
  test('unlocked from the menu, which stays open, the caret comes back once the menu is left', async () => {
    lockKeeping('/s/Plan.md', true)
    await unlockKeeping('/s/Plan.md', 'p1', { now: false })
    expect(world.focused).toBe(0)
    menuLeft('/s/Plan.md', 'p1', false)
    await new Promise((done) => setTimeout(done, 0))
    expect(world.focused).toBe(1)
  })
  test('leaving the menu of a page never written in takes no focus', async () => {
    menuLeft('/s/Plan.md', 'p1', false)
    await new Promise((done) => setTimeout(done, 0))
    expect(world.focused).toBe(0)
  })
  test('the caret comes back once, not on a later unlock', async () => {
    lockKeeping('/s/Plan.md', true)
    await unlockKeeping('/s/Plan.md', 'p1')
    lockKeeping('/s/Plan.md', false)
    await unlockKeeping('/s/Plan.md', 'p1')
    expect(world.focused).toBe(1)
  })
})
