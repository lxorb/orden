import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'
import { providePort } from '@orden/contracts'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { account } = await import('../../accounts/src/api')
account.token = 'guest-session'
account.guest = { id: 'g1', name: 'Windows wren' }
const PATH = '/spaces/Team/Plan.md'
const ITEM = { id: 'shared-plan', name: 'Plan', path: '/Plan.md' }
providePort('sync.store', { idOf: (path: string) => (path === PATH ? ITEM.id : null) } as never)
const plans = () => workspace.tabs.filter((one) => one.note.shared === ITEM.id || one.path === PATH)
beforeEach(async () => {
  disk.reset()
  disk.folders.add('/spaces/Team')
  disk.files.set(PATH, '# Plan\n\nwords\n')
  for (const tab of [...workspace.tabs]) workspace.close(tab.id, false)
  workspace.changeSpaces(() => [{ id: 'team', name: 'Team', root: '/spaces/Team' }])
  workspace.activeSpaceId = 'team'
  await workspace.loadTree()
})
test('a note opened from its link as a guest, then by its path as a member, is one tab on the path', async () => {
  workspace.openShared(ITEM, '# Plan\n\nwords\n')
  plans()[0]?.note.live.replace('# Plan\n\nwords\n\nmore from the guest\n')
  await workspace.openEntry(PATH)
  expect(plans()).toHaveLength(1)
  expect(plans()[0]?.path).toBe(PATH)
  expect(workspace.active?.path).toBe(PATH)
  expect([plans()[0]?.note.latest, plans()[0]?.dirty]).toEqual(['# Plan\n\nwords\n\nmore from the guest\n', true])
})
test('and the other way round, opened by its path first, its link shows that same tab', async () => {
  await workspace.openEntry(PATH)
  workspace.openShared(ITEM, '# Plan\n\nwords\n')
  expect(plans()).toHaveLength(1)
  expect(plans()[0]?.path).toBe(PATH)
})
