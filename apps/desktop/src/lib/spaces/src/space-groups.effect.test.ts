import { expect, test, vi } from 'vitest'

const pushed = vi.hoisted(() => ({ orders: 0 }))
vi.mock('../../sync-store/src/api', () => ({
  sync: {
    pushSpaceOrder: () => {
      pushed.orders += 1
    },
  },
}))
const { workspace } = await import('../../workspace/src/api')
const { spaceMenu } = await import('./api')

const SHARED = new Set(['/b', '/d'])
const ids = () => workspace.shownSpaces.map((one) => one.id)
function offered(id: string): string[] {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) throw new Error(id)
  return spaceMenu(space, () => undefined).flatMap((one) => (one && 'label' in one ? [one.label] : []))
}
async function nudge(id: string, label: 'Move up' | 'Move down') {
  const space = workspace.spaces.find((one) => one.id === id)
  const entry = space && spaceMenu(space, () => undefined).find((one) => one && 'label' in one && one.label === label)
  if (!entry || !('run' in entry)) throw new Error(`${id} ${label}`)
  entry.run()
  await vi.waitFor(() => expect(pushed.orders).toBeGreaterThan(0))
  pushed.orders = 0
}
test('your own spaces come first and shared ones after, each group in the order you gave it', () => {
  workspace.changeSpaces(() => [
    { id: 'b', name: 'Work', root: '/b' },
    { id: 'a', name: 'Home', root: '/a' },
    { id: 'd', name: 'Desk', root: '/d' },
    { id: 'c', name: 'Club', root: '/c' },
  ])
  workspace.sharedRoot = () => false
  expect(ids()).toEqual(['b', 'a', 'd', 'c'])
  workspace.sharedRoot = (root) => SHARED.has(root)
  expect(ids()).toEqual(['a', 'c', 'b', 'd'])
})
test('a space moves only within its group, never across the line', async () => {
  workspace.changeSpaces(() => [
    { id: 'b', name: 'Work', root: '/b' },
    { id: 'a', name: 'Home', root: '/a' },
    { id: 'd', name: 'Desk', root: '/d' },
    { id: 'c', name: 'Club', root: '/c' },
  ])
  workspace.sharedRoot = (root) => SHARED.has(root)
  expect(offered('a')).toContain('Move down')
  expect(offered('a')).not.toContain('Move up')
  expect(offered('c')).toContain('Move up')
  expect(offered('c')).not.toContain('Move down')
  expect(offered('b')).not.toContain('Move up')
  expect(offered('d')).not.toContain('Move down')
  await nudge('a', 'Move down')
  expect(ids()).toEqual(['c', 'a', 'b', 'd'])
  await nudge('d', 'Move up')
  expect(ids()).toEqual(['c', 'a', 'd', 'b'])
  await nudge('d', 'Move down')
  expect(ids()).toEqual(['c', 'a', 'b', 'd'])
})
