import { beforeEach, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'
import { providePort, workspaceView } from '@orden/contracts'

const world = vi.hoisted((): { mirrors: Record<string, string> } => ({ mirrors: {} }))
const store = vi.hoisted(() => ({
  remoteIdFor: (root: string) => world.mirrors[root] ?? null,
  roleKept: () => null,
}))
vi.mock('../../sync-store/src/api', () => ({ sync: store }))
serveSyncStore(store)
vi.mock('../../workspace/src/api', () => {
  const spaces = [
    { id: 'theirs', name: 'Theirs', root: '/spaces/Theirs' },
    { id: 'mine', name: 'Mine', root: '/spaces/Mine' },
  ]
  return {
    workspace: {
      spaces,
      shownSpaces: spaces,
      sharedRoot: (root: string) => root === '/spaces/Theirs',
      archivedSpaces: new Set<string>(),
      activeSpaceId: 'mine',
      tabs: [],
      fileOps: { follow: () => undefined },
    },
  }
})
const { account } = await import('../../accounts/src/account.svelte')
const { spaceMenu } = await import('./late')
const { workspace } = await import('../../workspace/src/api')
providePort('workspace.view', { ...workspaceView(), spaces: workspace.spaces })
function rows(id: string) {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) throw new Error(id)
  return spaceMenu(space, () => undefined).flatMap((one) => (one && 'label' in one ? [one] : []))
}
const labels = (id: string): string[] => rows(id).map((one) => one.label)
beforeEach(() => {
  world.mirrors = { '/spaces/Theirs': 'remote-theirs', '/spaces/Mine': 'remote-mine' }
  Object.assign(account, { listed: true })
})
test.each(['write', 'read'])(
  'the menu of a space leaves its name, icon, chats and sharing to Settings, and one held as %s is left, not deleted',
  (role) => {
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role, shared: true, sharedItems: [] },
      { id: 'remote-mine', name: 'Mine', role: 'owner', shared: false, sharedItems: [] },
    ] as unknown as typeof account.spaces
    expect(labels('theirs')).toEqual(['Settings', 'Nickname', 'Archive', 'Leave space'])
    expect(labels('mine')).toEqual(['Settings', 'Archive', 'Delete space'])
    expect(rows('theirs').filter((one) => !('icon' in one))).toEqual([])
  },
)
