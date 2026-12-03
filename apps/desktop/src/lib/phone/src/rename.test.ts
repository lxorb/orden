import { afterEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'

vi.stubGlobal('localStorage', memoryStorage())
const writable = { yes: true }
vi.mock('../../sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../sharing/src/api')>()),
  canWriteAt: () => writable.yes,
}))
const { prompt } = await import('../../ui-kit/src/api')
const { workspace } = await import('../../workspace/src/api')
const { renameShown } = await import('./rename')
function answers(...said: (string | null)[]) {
  return vi
    .spyOn(prompt, 'ask')
    .mockClear()
    .mockImplementation(() => Promise.resolve(said.shift() ?? null))
}
function draft() {
  workspace.tabs = []
  workspace.openBlank('Wren', '# Wren')
  const tab = workspace.active
  if (!tab) throw new Error('no tab')
  return tab
}
afterEach(() => {
  vi.restoreAllMocks()
  writable.yes = true
  workspace.tabs = []
})
test('asks for the name the note has and gives it the one typed', async () => {
  const tab = draft()
  tab.note.path = '/space/Wren.md'
  const asked = answers('Heron')
  const retitled = vi.spyOn(workspace, 'retitle').mockResolvedValue(null)
  await renameShown(tab)
  expect(asked.mock.calls[0]?.[0]).toMatchObject({ value: 'Wren', confirmLabel: 'Rename' })
  expect(retitled).toHaveBeenCalledWith('/space/Wren.md', 'Heron')
})
test('asks again with what is wrong and the words typed, until the name is taken or left', async () => {
  const tab = draft()
  tab.note.path = '/space/Wren.md'
  const asked = answers('a/b', null)
  vi.spyOn(workspace, 'retitle').mockResolvedValue('A name cannot hold a slash')
  await renameShown(tab)
  expect(asked.mock.calls[1]?.[0]).toMatchObject({ title: 'A name cannot hold a slash', value: 'a/b' })
  expect(asked).toHaveBeenCalledTimes(2)
})
test('names a draft without a file, and asks nothing where the note may not be written', async () => {
  const tab = draft()
  answers('Heron')
  await renameShown(tab)
  expect(tab.note.name).toBe('Heron')
  tab.note.path = '/space/Wren.md'
  writable.yes = false
  const asked = answers('Kite')
  await renameShown(tab)
  expect(asked).not.toHaveBeenCalled()
})
