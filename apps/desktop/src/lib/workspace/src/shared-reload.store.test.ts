import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { appStarts, doorsShut, firstStart } from '../../../../test/window-lives'

vi.mock('../../platform/src/tauri', () => machine())
disk.folders.add('/spaces/Work')
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const ITEM = { id: 'shared-plan', name: 'Plan', path: '/Team/Plan.md' }
async function launch() {
  const { workspace } = await appStarts(doorsShut)
  const { account } = await import('../../accounts/src/api')
  account.token = 'guest-session'
  account.heardGuest({ id: 'g1', name: 'Windows wren' })
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: '/spaces/Work' }])
  return workspace
}
test('a shared note opened from its link again and again, with reloads between, is one tab', async () => {
  let workspace = await launch()
  await firstStart(workspace)
  for (let round = 0; round < 3; round += 1) {
    if (round > 0) {
      workspace = await launch()
      await workspace.restore()
      await (await import('./sets.svelte')).sets.wake()
      expect(workspace.showingShared(ITEM.id)).toBe(true)
    }
    workspace.openShared(ITEM, '# Plan\n')
    const open = workspace.tabs.find((one) => one.note.shared === ITEM.id)
    open?.note.live!.became(`# Plan\n\nwritten in round ${String(round)}\n`, 'here')
    workspace.persist()
    expect(await workspace.persisted).toBe(true)
  }
  expect(workspace.tabs.filter((one) => one.note.shared === ITEM.id || one.name === ITEM.name)).toHaveLength(1)
  expect(workspace.active?.note.shared).toBe(ITEM.id)
})
