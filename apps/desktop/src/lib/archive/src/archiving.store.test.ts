import { expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

vi.mock('../../platform/src/tauri', (original) => machine(original))
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('../../workspace/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const { archive, unarchive } = await import('./archiving')
test('archiving and taking back more than one file is asked about, one file is not', async () => {
  disk.folders.add('/space/Full')
  for (const path of ['a.md', 'b.md', 'c.md', 'Full/one.md', 'Full/two.md']) disk.files.set(`/space/${path}`, path)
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
