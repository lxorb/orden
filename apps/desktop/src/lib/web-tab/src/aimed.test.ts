import { beforeEach, expect, test, vi } from 'vitest'
import { changesIn } from '../../../../test/changes'

const files = new Map<string, string>()
const lockedPaths = new Set<string>()
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
vi.mock('../../file-writes/src/api', () => changesIn(files))
vi.mock('../../page-lock/src/api', () => ({
  pageLock: { state: (path: string) => (lockedPaths.has(path) ? 'locked' : null) },
}))
const { aimed } = await import('./aimed')
const PATH = '/Notes/Docs.url'
const FILE = '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\nTitle=Docs\r\n'
const tab = { id: 't', kind: 'web', path: PATH }
const aim = async (url: string) => {
  const kept: string[] = []
  const ws = { keep: (id: string) => void kept.push(id), persist: () => undefined }
  await aimed(ws as never, tab as never, url)
  return kept
}
beforeEach(() => {
  files.clear()
  files.set(PATH, FILE)
  lockedPaths.clear()
})
test('an address typed into an unlocked page is the page its file now names', async () => {
  expect(await aim('https://svelte.dev/docs/kit')).toEqual(['t'])
  expect(files.get(PATH)).toContain('URL=https://svelte.dev/docs/kit')
  expect(files.get(PATH)).toContain('Title=Docs')
})
test('an address typed for a file that is gone does not make it again', async () => {
  files.clear()
  await aim('https://svelte.dev/docs/kit')
  expect(files.size).toBe(0)
})
test('an address typed into a locked page is gone to, and the file keeps the page it was locked on (#1947)', async () => {
  lockedPaths.add(PATH)
  expect(await aim('https://elsewhere.example/')).toEqual(['t'])
  expect(files.get(PATH)).toBe(FILE)
})
