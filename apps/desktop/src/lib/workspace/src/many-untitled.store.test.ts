import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'
import { awaitedGrowth, GROWS_AT_MOST, spent } from '../../../../../../scripts/growth'

vi.mock('../../platform/src/tauri', (original) => machine(original))
disk.folds = true
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
const ROOT = '/space'
async function spaceOf(size: number) {
  disk.reset()
  for (let at = 0; at < size; at++) disk.files.set(`${ROOT}/notes/note ${at}.md`, '')
  for (let at = 1; at <= size / 4; at++) {
    disk.files.set(`${ROOT}/${at === 1 ? 'Untitled' : `Untitled ${at}`}.md`, '')
  }
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: ROOT }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  await workspace.loadTree()
}
async function named(size: number): Promise<number> {
  await spaceOf(size)
  let name = ''
  const took = await spent(async () => (name = await workspace.freeNameOnDisk(ROOT, 'Untitled.md')))
  expect(name).toBe(`Untitled ${size / 4 + 1}.md`)
  return took
}
describe('a new note’s name in a space full of untitled notes', () => {
  test('is found in time that grows with the space, not with the space times the untitled', async () => {
    expect(await awaitedGrowth(named, 800)).toBeLessThan(GROWS_AT_MOST)
  }, 60000)
})
