import { providePort } from '@orden/contracts'
import { afterEach, expect, test, vi } from 'vitest'

const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/api')
const { templates, templateWords } = await import('./templates')
const ROOT = '/space'
const SHUT = `${ROOT}/Templates/Diary.md`
const OPEN = `${ROOT}/Templates/Meeting.md`
const LOCK = { root: ROOT, key: 'Templates/Diary.md', way: 'password' as const }
afterEach(() => {
  vi.restoreAllMocks()
  unlocks.lockAll()
  workspace.protection.set(ROOT, SHUT, null)
})
test('a protected template that is shut is not offered, and a new note asking for it is not made and says why', async () => {
  vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue({ id: 's', name: 'S', root: ROOT })
  vi.spyOn(workspace, 'notes', 'get').mockReturnValue([
    { name: 'Diary.md', path: SHUT },
    { name: 'Meeting.md', path: OPEN },
  ] as never)
  vi.spyOn(workspace, 'noteText').mockResolvedValue('what nobody may read')
  workspace.protection.set(ROOT, SHUT, 'password')
  unlocks.lockAll()
  expect((await templates()).map((one) => one.path)).toEqual([OPEN])
  const said: string[] = []
  const told = providePort('shell.notice', { say: (words: string) => said.push(words) })
  expect(await templateWords(SHUT, 'Today')).toBeNull()
  told()
  expect(said).toEqual(['Diary is protected'])
  unlocks.unlock([LOCK])
  expect((await templates()).map((one) => one.path)).toEqual([SHUT, OPEN])
  expect(await templateWords(SHUT, 'Today')).toContain('what nobody may read')
})
