import { beforeEach, expect, test, vi } from 'vitest'
import { Matcher } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import type { Entry } from '@orden/contracts'

const disk = vi.hoisted(() => ({
  records: new Map<string, string>(),
  files: new Map<string, { modified: number; mark?: string; pages: string[][] | null }>(),
  opened: [] as string[],
  walks: 0,
  away: '',
}))
const entry = (path: string, modified: number, children?: Entry[]): Entry => ({
  name: path.split('/').pop() ?? '',
  path,
  is_dir: !!children,
  modified,
  created: 0,
  children: children ?? [],
})
const files = () =>
  [...disk.files].map(([path, { modified, mark }]) => ({ ...entry(path, modified), ...(mark ? { mark } : {}) }))
vi.mock('../../platform/src/tauri', () => ({
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const path = args.path as string
    switch (command) {
      case 'read_tree':
        disk.walks += 1
        return Promise.resolve(entry('/space', 0, [entry('/space/Notes', 0, files())]))
      case 'read_paper_text':
        return Promise.resolve(disk.records.get(path) ?? '')
      case 'write_paper_text':
        if (args.content) disk.records.set(path, args.content as string)
        else disk.records.delete(path)
        return Promise.resolve()
      default:
        return Promise.resolve([...disk.records].map(([at, content]) => ({ path: at, size: content.length })))
    }
  },
}))
vi.mock('./document', () => ({
  openDocument: (path: string) => {
    disk.opened.push(path)
    const pages = disk.files.get(path)?.pages
    if (path === disk.away) return Promise.reject(new Error('the drive did not answer'))
    if (!pages) return Promise.reject(Object.assign(new Error('locked'), { name: 'PasswordException' }))
    return Promise.resolve({
      hash: JSON.stringify(pages),
      close: () => Promise.resolve(),
      doc: {
        numPages: pages.length,
        getPage: (number: number) =>
          Promise.resolve({
            getTextContent: () => Promise.resolve({ items: pages[number - 1]?.map((str) => ({ str })) }),
            cleanup: () => undefined,
          }),
      },
    })
  },
}))
vi.mock('../../launch/src/api', () => ({ startup: { turn: () => Promise.resolve() } }))
let index: typeof import('./papers')
let extract: typeof import('./extract')
const INK = '/space/Notes/Ink.pdf'
const hits = (words: string) => index.searchPapers('/space', new Matcher(parseQuery(words)), 20).map((hit) => hit.path)
async function restarted() {
  vi.resetModules()
  index = await import('./papers')
  extract = await import('./extract')
  disk.opened = []
}
beforeEach(async () => {
  disk.files.clear()
  disk.records.clear()
  await restarted()
})
test('the PDFs of a space are read once, and again when one is new or was written since', async () => {
  disk.files.set(INK, { modified: 1, pages: [['a study', ' of ink']] })
  disk.files.set('/space/Notes/Locked.pdf', { modified: 1, pages: null })
  void extract.readPapers('/space', files())
  await vi.waitFor(() => expect(hits('study of ink')).toEqual([INK]))
  await restarted()
  void extract.readPapers('/space', files())
  await vi.waitFor(() => expect(disk.opened).toEqual(['/space/Notes/Locked.pdf']))
  expect(hits('study of ink')).toEqual([INK])
  disk.files.set(INK, { modified: 2, pages: [['about water']] })
  disk.files.set('/space/Notes/New.pdf', { modified: 1, pages: [['more ink']] })
  void extract.readPapers('/space', files())
  await vi.waitFor(() => expect(hits('ink file:New')).toEqual(['/space/Notes/New.pdf']), 5000)
  expect(hits('study')).toEqual([])
  expect(hits('water')).toEqual([INK])
  expect(disk.opened.filter((path) => path.endsWith('Locked.pdf'))).toHaveLength(1)
}, 10_000)
test('a list with no change to its PDFs reads nothing', async () => {
  disk.files.set(INK, { modified: 1, pages: [['ink']] })
  await extract.readPapers('/space', files())
  const { walks } = disk
  await extract.readPapers('/space', [...files(), entry('/space/Notes/Plan.md', 9)])
  expect(disk.walks).toBe(walks)
}, 10_000)
test('a PDF that could not be reached is read when the space is listed again', async () => {
  disk.files.set(INK, { modified: 1, pages: [['ink']] })
  disk.away = INK
  await extract.readPapers('/space', files())
  expect(hits('ink')).toEqual([])
  disk.away = ''
  await extract.readPapers('/space', files())
  expect(hits('ink')).toEqual([INK])
}, 10_000)
test('a paper that took the place of another of its time is read, and what was kept without a mark is not read for that alone (lxorb/orden-issues#3192)', async () => {
  disk.files.set(INK, { modified: 1, pages: [['ink']] })
  await extract.readPapers('/space', files())
  await restarted()
  disk.files.set(INK, { modified: 1, mark: 'a', pages: [['ink']] })
  await extract.readPapers('/space', files())
  expect(disk.opened).toEqual([])
  await restarted()
  disk.files.set(INK, { modified: 1, mark: 'b', pages: [['water']] })
  await extract.readPapers('/space', files())
  expect([hits('ink'), hits('water')]).toEqual([[], [INK]])
})
