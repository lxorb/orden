import { beforeEach, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'

const world = vi.hoisted((): { mirrors: Record<string, string>; orders: number } => ({ mirrors: {}, orders: 0 }))
const store = vi.hoisted(() => ({
  remoteIdFor: (root: string) => world.mirrors[root] ?? null,
  roleKept: () => null,
  pushSpaceOrder: () => {
    world.orders += 1
  },
}))
vi.mock('../../sync-store/src/api', () => ({ sync: store }))
serveSyncStore(store)
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { spaceMenu } = await import('./space-menu')

const SHARED = new Set(['/b', '/d'])
const ids = () => workspace.shownSpaces.map((one) => one.id)
function rows(id: string) {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) throw new Error(id)
  return spaceMenu(space, () => undefined).flatMap((one) => (one && 'label' in one ? [one] : []))
}
const labels = (id: string): string[] => rows(id).map((one) => one.label)
async function nudge(id: string, label: 'Move up' | 'Move down') {
  const entry = rows(id).find((one) => one.label === label)
  if (!entry || !('run' in entry)) throw new Error(`${id} ${label}`)
  entry.run()
  await vi.waitFor(() => expect(world.orders).toBeGreaterThan(0))
  world.orders = 0
}
beforeEach(() => {
  world.mirrors = {}
  workspace.changeSpaces(() => [
    { id: 'b', name: 'Work', root: '/b' },
    { id: 'a', name: 'Home', root: '/a' },
    { id: 'd', name: 'Desk', root: '/d' },
    { id: 'c', name: 'Club', root: '/c' },
  ])
})
test.each(['write', 'read'])(
  'the menu of a space leaves its name, icon, chats and sharing to Settings, and one held as %s is left, not deleted',
  (role) => {
    world.mirrors = { '/spaces/Theirs': 'remote-theirs', '/spaces/Mine': 'remote-mine' }
    workspace.changeSpaces(() => [
      { id: 'theirs', name: 'Theirs', root: '/spaces/Theirs' },
      { id: 'mine', name: 'Mine', root: '/spaces/Mine' },
    ])
    workspace.sharedRoot = (root) => root === '/spaces/Theirs'
    Object.assign(account, { listed: true })
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role, shared: true, sharedItems: [] },
      { id: 'remote-mine', name: 'Mine', role: 'owner', shared: false, sharedItems: [] },
    ] as unknown as typeof account.spaces
    expect(labels('theirs')).toEqual(['Settings', 'Nickname', 'Archive', 'Leave space'])
    expect(labels('mine')).toEqual(['Settings', 'Archive', 'Delete space'])
    expect(rows('theirs').filter((one) => !('icon' in one))).toEqual([])
  },
)
test('your own spaces come first and shared ones after, each group in the order you gave it', () => {
  workspace.sharedRoot = () => false
  expect(ids()).toEqual(['b', 'a', 'd', 'c'])
  workspace.sharedRoot = (root) => SHARED.has(root)
  expect(ids()).toEqual(['a', 'c', 'b', 'd'])
})
test('a space moves only within its group, never across the line', async () => {
  workspace.sharedRoot = (root) => SHARED.has(root)
  expect(labels('a')).toContain('Move down')
  expect(labels('a')).not.toContain('Move up')
  expect(labels('c')).toContain('Move up')
  expect(labels('c')).not.toContain('Move down')
  expect(labels('b')).not.toContain('Move up')
  expect(labels('d')).not.toContain('Move down')
  await nudge('a', 'Move down')
  expect(ids()).toEqual(['c', 'a', 'b', 'd'])
  await nudge('d', 'Move up')
  expect(ids()).toEqual(['c', 'a', 'd', 'b'])
  await nudge('d', 'Move down')
  expect(ids()).toEqual(['c', 'a', 'b', 'd'])
})
