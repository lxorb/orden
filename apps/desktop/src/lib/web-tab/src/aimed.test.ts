import { beforeEach, expect, test, vi } from 'vitest'

const written: { path: string; content: string }[] = []
const lockedPaths = new Set<string>()
const GONE = '/Notes/Gone.url'
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
vi.mock('../../file-writes/src/api', () => ({
  writeFile: (path: string, content: string) => {
    written.push({ path, content })
    return path === GONE ? Promise.reject(new Error('it is gone')) : Promise.resolve()
  },
}))
vi.mock('../../page-lock/src/api', () => ({
  pageLock: { state: (path: string) => (lockedPaths.has(path) ? 'locked' : null) },
}))
const { aimed } = await import('./aimed')
const PATH = '/Notes/Docs.url'
const FILE = '[InternetShortcut]\r\nURL=https://svelte.dev/docs\r\nTitle=Docs\r\n'
function tabOf(text = FILE) {
  const tab = {
    id: 't',
    kind: 'web',
    path: PATH,
    doc: text,
    note: { replace: (next: string) => (tab.doc = next) },
  }
  return tab
}
const ws = { keep: () => undefined, persist: () => undefined }
beforeEach(() => {
  written.length = 0
  lockedPaths.clear()
})
test('an address typed into an unlocked page is the page its file now names', async () => {
  const tab = tabOf()
  await aimed(ws, tab as never, 'https://svelte.dev/docs/kit')
  expect(written.map((one) => one.path)).toEqual([PATH])
  expect(tab.doc).toContain('URL=https://svelte.dev/docs/kit')
})
test('an address the file did not take is not said to be in it, so it is written the next time', async () => {
  const tab = { ...tabOf(), path: GONE }
  tab.note.replace = (next: string) => (tab.doc = next)
  await aimed(ws, tab as never, 'https://svelte.dev/docs/kit')
  expect(written).toHaveLength(1)
  expect(tab.doc).toBe(FILE)
})
test('an address typed into a locked page is gone to, and the file keeps the page it was locked on (#1947)', async () => {
  lockedPaths.add(PATH)
  const kept: string[] = []
  const tab = tabOf()
  await aimed({ ...ws, keep: (id: string) => kept.push(id) }, tab as never, 'https://elsewhere.example/')
  expect(written).toEqual([])
  expect(tab.doc).toBe(FILE)
  expect(kept).toEqual(['t'])
})
