import { describe, expect, test, vi } from 'vitest'
import { awaitedGrowth, GROWS_AT_MOST, spent } from '../../../../../../scripts/growth'

const disk = vi.hoisted(() => ({ current: null as import('../../../../test/disk').Disk | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args?: Record<string, unknown>) => {
    if (!disk.current) throw new Error('no disk')
    return disk.current.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
disk.current = new Disk(true)
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./api')
const ROOT = '/space'
async function spaceOf(size: number) {
  const one = disk.current!
  one.reset()
  for (let at = 0; at < size; at++) one.files.set(`${ROOT}/notes/note ${at}.md`, '')
  for (let at = 1; at <= size / 4; at++) {
    one.files.set(`${ROOT}/${at === 1 ? 'Untitled' : `Untitled ${at}`}.md`, '')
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
