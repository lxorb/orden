import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { providePort } from '@orden/contracts'

vi.mock('../../platform/src/tauri', () => machine())
const { workspace } = await import('./workspace.svelte')
const { account } = await import('../../accounts/src/api')
account.token = 'guest-session'
account.heardGuest({ id: 'g1', name: 'Windows wren' })
const PATH = '/spaces/Team/Plan.md'
const ITEM = { id: 'shared-plan', name: 'Plan', path: '/Plan.md' }
const ids = new Map([[PATH, ITEM.id]])
providePort('sync.store', { idOf: (path: string) => ids.get(path) ?? null } as never)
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
  plans()[0]?.note.live!.became('# Plan\n\nwords\n\nmore from the guest\n', 'here')
  await workspace.openEntry(PATH)
  expect(plans()).toHaveLength(1)
  expect(plans()[0]?.path).toBe(PATH)
  expect(workspace.active?.path).toBe(PATH)
  expect([plans()[0]?.note.text, plans()[0]?.dirty]).toEqual(['# Plan\n\nwords\n\nmore from the guest\n', true])
})
test('a note shared with a guest opens for reading when it was last read', () => {
  for (const reading of [true, false]) {
    workspace.openShared(ITEM, '# Plan\n')
    workspace.toggleReading()
    workspace.close(plans()[0]!.id, false)
    workspace.openShared(ITEM, '# Plan\n')
    expect(plans()[0]?.reading).toBe(reading)
    workspace.close(plans()[0]!.id, false)
  }
})
test('and the other way round, opened by its path first, its link shows that same tab', async () => {
  await workspace.openEntry(PATH)
  workspace.openShared(ITEM, '# Plan\n\nwords\n')
  expect(plans()).toHaveLength(1)
  expect(plans()[0]?.path).toBe(PATH)
})
test('words a member has not saved stay when what the guest typed can be merged at last', async () => {
  const [trip, path] = [{ id: 'shared-trip', name: 'Trip', path: '/Trip.md' }, '/spaces/Team/Trip.md']
  ids.set(path, trip.id)
  const line = 'The quick brown fox jumps over the lazy dog today'
  const base = `# Plan\n\n${line}\n`
  workspace.openShared(trip, base)
  workspace.active?.note.live!.became(base.replace(line, 'Seven red hens cross a road at noon'), 'here')
  disk.files.set(path, base.replace(line, 'Nobody has seen any animals here since March'))
  await workspace.openEntry(path)
  expect(workspace.tabs.map((one) => one.path)).toEqual([null, path])
  disk.files.set(path, base)
  workspace.active?.note.replace(`${base}\nnot saved yet\n`)
  await workspace.openEntry(path)
  expect(workspace.active?.note.text).toBe('# Plan\n\nSeven red hens cross a road at noon\n\nnot saved yet\n')
})
