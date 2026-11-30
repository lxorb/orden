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
function rows(id: string) {
  const space = workspace.spaces.find((one) => one.id === id)
  if (!space) throw new Error(id)
  return spaceMenu(space).flatMap((one) => (one && 'label' in one ? [one] : []))
}
const labels = (id: string): string[] => rows(id).map((one) => one.label)
beforeEach(() => {
  world.mirrors = { '/spaces/Theirs': 'remote-theirs', '/spaces/Mine': 'remote-mine' }
  account.listed = true
})
const SETTINGS_ONLY = ['Rename', 'Choose an icon', 'Turn chats on', 'Turn chats off']
describe('a space’s menu', () => {
  test('leaves its name, its icon and its chats to Settings, for every role', () => {
    for (const role of ['owner', 'admin', 'write', 'read']) {
      account.spaces = [
        { id: 'remote-theirs', name: 'Theirs', role, admin: role === 'admin', shared: true, sharedItems: [] },
        { id: 'remote-mine', name: 'Mine', role: 'owner', shared: false, sharedItems: [] },
      ] as unknown as typeof account.spaces
      for (const id of ['theirs', 'mine']) {
        expect(labels(id), `${role} ${id}`).toContain('Settings')
        for (const gone of SETTINGS_ONLY) expect(labels(id), `${role} ${id}`).not.toContain(gone)
      }
    }
  })
  test('gives every row of a space shared with one an icon', () => {
    account.spaces = [
      { id: 'remote-theirs', name: 'Theirs', role: 'write', shared: true, sharedItems: [] },
    ] as unknown as typeof account.spaces
    expect(labels('theirs')).toEqual(['Settings', 'Nickname', 'Archive', 'Leave space'])
    expect(rows('theirs').filter((one) => !('icon' in one))).toEqual([])
  })
})
