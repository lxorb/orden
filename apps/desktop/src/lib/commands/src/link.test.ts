import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const copied: string[] = []
vi.mock('../../ui-controls/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui-controls/src/api')>()),
  copyText: (words: string) => Promise.resolve(void copied.push(words)),
}))
const { workspace } = await import('../../workspace/src/api')
const { appCommands } = await import('./api')
const { readUri } = await import('../../automation/src/uri')
workspace.changeSpaces(() => [
  { id: 'day', name: 'Day job', root: '/spaces/Day job' },
  { id: 'old', name: 'Old', root: '/spaces/Old' },
])
workspace.activeSpaceId = 'day'
const DOC = 'before\n\n# Q&A\n\nwords'
async function copies(path: string | null, cursor = 0) {
  const tab = { kind: 'note', path, name: 'Plan', doc: DOC, cursor, note: { path, kind: 'note', text: DOC } }
  vi.spyOn(workspace, 'active', 'get').mockReturnValue(tab as never)
  const row = appCommands().find((one) => one.id === 'copy-uri')
  if (row?.disabled) return null
  await row?.run()
  return readUri(copied.at(-1) ?? '')?.args
}
beforeEach(() => copied.splice(0))
test('a copied link names the note by its space, with the heading the caret is under', async () => {
  const link = { space: 'Day job', path: 'reading & notes/Plan B.md' }
  expect(await copies('/spaces/Day job/reading & notes/Plan B.md')).toEqual(link)
  expect(await copies('/spaces/Day job/reading & notes/Plan B.md', DOC.length)).toEqual({ ...link, heading: 'Q&A' })
})
test('a note of another space than the open one is linked by its own space', async () => {
  expect(await copies('/spaces/Old/Trips/Rome.md')).toEqual({ space: 'Old', path: 'Trips/Rome.md' })
})
test('a file of no space, or one not saved yet, has no link to copy', async () => {
  expect(await copies('/config/custom.css')).toBeNull()
  expect(await copies(null)).toBeNull()
})
