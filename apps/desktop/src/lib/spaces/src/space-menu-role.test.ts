import { beforeEach, describe, expect, test, vi } from 'vitest'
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
      sharedRoot: () => false,
      archivedSpaces: new Set<string>(),
      activeSpaceId: 'mine',
      tabs: [],
      fileOps: { follow: () => undefined },
    },
  }
})
vi.mock('../../sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../sharing/src/api')>()),
  protectEntries: () => [],
}))
const { account } = await import('../../accounts/src/account.svelte')
const { spaceMenu } = await import('./api')
const { workspace } = await import('../../workspace/src/api')
providePort('workspace.view', { ...workspaceView(), spaces: workspace.spaces })
const ICON = 'Choose an icon'
function labels(id: string): string[] {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) throw new Error(id)
  return spaceMenu(space).flatMap((one) => (one && 'label' in one ? [one.label] : []))
}
beforeEach(() => {
  world.mirrors = { '/spaces/Theirs': 'remote-theirs', '/spaces/Mine': 'remote-mine' }
  account.listed = true
})
describe('choosing a space’s icon', () => {
  test('is not offered to somebody the space was shared with to read', () => {
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role: 'read', shared: true, sharedItems: [] },
      { id: 'remote-mine', name: 'Mine', role: 'owner', shared: false, sharedItems: [] },
    ] as unknown as typeof account.spaces
    expect(labels('theirs')).not.toContain(ICON)
    expect(labels('mine')).toContain(ICON)
  })
  test('is offered to somebody who may write there', () => {
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role: 'write', shared: true, sharedItems: [] },
    ] as unknown as typeof account.spaces
    expect(labels('theirs')).toContain(ICON)
  })
  test('is offered for a space that is on this computer only', () => {
    world.mirrors = {}
    account.listed = false
    account.spaces = []
    expect(labels('theirs')).toContain(ICON)
  })
})
describe('renaming a space', () => {
  const listing = (role: string, admin: boolean) => {
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role, admin, shared: true, sharedItems: [] },
    ] as unknown as typeof account.spaces
  }
  test('is offered to its owner and to an admin, and not to somebody who only writes there', () => {
    listing('write', true)
    expect(labels('theirs')).toContain('Rename')
    listing('write', false)
    expect(labels('theirs')).not.toContain('Rename')
    listing('owner', false)
    expect(labels('theirs')).toContain('Rename')
  })
})
