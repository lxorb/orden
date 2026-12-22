import { expect, test, vi } from 'vitest'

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
const hard = new Disk()
disk.current = hard
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const { archive, unarchive } = await import('./archiving')
test('archiving and taking back more than one file is asked about, one file is not', async () => {
  hard.folders.add('/space/Full')
  for (const path of ['a.md', 'b.md', 'c.md', 'Full/one.md', 'Full/two.md']) hard.files.set(`/space/${path}`, path)
  workspace.changeSpaces(() => [{ id: 's', name: 'Notes', root: '/space' }])
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  await workspace.loadTree()
  const asked: string[] = []
  let answer: { ticked: boolean } | null = null
  vi.spyOn(prompt, 'confirmTicking').mockImplementation((question) => {
    asked.push(question.title)
    return Promise.resolve(answer)
  })
  await archive(['/space/a.md', '/space/b.md'])
  expect(workspace.archive.keysOf('/space').size).toBe(0)
  answer = { ticked: false }
  await archive(['/space/a.md', '/space/Full'])
  await archive(['/space/c.md'])
  await unarchive('/space/Full')
  expect(asked).toEqual(['Archive 2 files?', 'Archive 2 items with 3 files?', 'Unarchive Full with 2 files?'])
  expect([...workspace.archive.keysOf('/space')].sort()).toEqual(['a.md', 'c.md'])
})
