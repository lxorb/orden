import { providePort } from '@orden/contracts'
import { afterEach, expect, test, vi } from 'vitest'

const { workspace } = await import('../../workspace/src/api')
const { unlocks } = await import('../../protect/src/api')
const { templates, templateWords } = await import('./templates')
const ROOT = '/space'
const SHUT = `${ROOT}/Templates/Diary.md`
const OPEN = `${ROOT}/Templates/Meeting.md`
const SPACE = { id: 's', name: 'S', root: ROOT }
const LOCK = { root: ROOT, key: 'Templates/Diary.md', way: 'password' as const }
afterEach(() => {
  vi.restoreAllMocks()
  unlocks.lockAll()
  workspace.protection.set(ROOT, SHUT, null)
})
const said: string[] = []
providePort('shell.notice', { say: (words: string) => said.push(words) })
test('a protected template that is shut is not offered, and a new note asking for it is not made and says why', async () => {
  vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue(SPACE)
  vi.spyOn(workspace, 'notes', 'get').mockReturnValue([
    { name: 'Diary.md', path: SHUT },
    { name: 'Meeting.md', path: OPEN },
  ] as never)
  vi.spyOn(workspace, 'noteText').mockResolvedValue('what nobody may read')
  workspace.protection.set(ROOT, SHUT, 'password')
  unlocks.lockAll()
  expect((await templates(SPACE)).map((one) => one.path)).toEqual([OPEN])
  said.length = 0
  expect(await templateWords(SHUT, 'Today')).toBeNull()
  expect(said).toEqual(['Diary is protected'])
  unlocks.unlock([LOCK])
  expect((await templates(SPACE)).map((one) => one.path)).toEqual([SHUT, OPEN])
  expect(await templateWords(SHUT, 'Today')).toContain('what nobody may read')
})
