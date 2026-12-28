import { beforeEach, expect, test, vi } from 'vitest'
import type { SpaceLinks } from '@orden/scan/note'
import { parseQuery } from '@orden/scan/search/query'

const disk = vi.hoisted(() => ({
  files: new Map<string, string | null>(),
  asked: [] as string[][],
  told: [] as string[],
  unread: false,
  listed: 0,
  slow: Promise.resolve(),
}))
vi.mock('../../../crate/src/api', () => {
  const below = (root: string) => (root.endsWith('\\Work') ? 'Work/' : '')
  return {
    listFiles: (root: string, heard: (file: object) => void) => {
      for (const [path, words] of disk.files)
        if (path.startsWith(below(root)))
          heard({
            path: path.slice(below(root).length),
            size: words?.length ?? 9,
            mtime: 5,
            ctime: 4,
            mark: `${path} ${words ?? ''}`,
          })
      disk.listed += 1
      return Promise.resolve({ away: ['Out'], unread: disk.unread })
    },
    invoke: (command: string, { root, paths }: { root: string; paths: string[] }) => {
      if (command !== 'read_words') throw new Error(command)
      disk.asked.push(paths)
      const some = paths.slice(0, 2).map((path) => below(root) + path)
      disk.told.push(...some)
      return disk.slow.then(() => some.map((path) => disk.files.get(path) ?? null))
    },
  }
})
const { internalInvoke, searchHere, warmHere } = await import('../api')
const ROOT = 'C:\\Notes'
async function found(words: string, root = ROOT) {
  const paths: string[] = []
  const hear = ({ hits }: { hits: { path: string }[] }) => paths.push(...hits.map((hit) => hit.path))
  return { ended: await searchHere(root, parseQuery(words), [], 50, hear, []), paths }
}
beforeEach(() => {
  disk.asked = []
  disk.unread = false
  disk.listed = 0
  disk.files = new Map([
    ['Plan.md', '# Plan\n\n[[Deep]] tulip'],
    ['Site.url', '[InternetShortcut]\nURL=https://example.com\n'],
    ['Work/Deep.md', 'a tulip'],
    ['shot.pdf', '%PDF'],
    ['shot.pdf.highlights.json', '{}'],
  ])
})
test('a folder is indexed by the reader a kept space has, from words the crate hands over a load at a time', async () => {
  const { notes, files, away } = await internalInvoke<SpaceLinks>('scan_links', { root: ROOT })
  expect(notes.map(({ path, links, address }) => [path, links.length, address ?? null])).toEqual([
    ['Plan.md', 1, null],
    ['Site.url', 0, 'https://example.com'],
    ['Work/Deep.md', 0, null],
  ])
  expect(notes[2]?.stamp).toEqual({ size: 7, mtime: 5, ctime: 4, mark: 'Work/Deep.md a tulip' })
  expect(files).toEqual(['Site.url', 'shot.pdf'])
  expect(away).toEqual(['Out'])
  expect(disk.asked).toEqual([['Plan.md', 'Site.url', 'Work/Deep.md'], ['Work/Deep.md']])
})
test('a file whose words will not read is still a file of the folder, so what links to it finds it', async () => {
  for (const name of ['Board.canvas', 'Site.url']) disk.files.set(name, null)
  const { files } = await internalInvoke<SpaceLinks>('scan_links', { root: ROOT })
  expect(files).toEqual(['Board.canvas', 'Site.url', 'shot.pdf'])
})
const scan = (root: string) => internalInvoke('scan_links', { root })
test.for<[string, (root: string) => Promise<unknown>]>([
  ['the search made ready', warmHere],
  ['a search', (root) => found('tulip', root)],
  ['the index of a folder in it', (root) => scan(`${root}\\Work`)],
])(
  'the notes of a space are read once for the index and %s, at the same time and after, with another space open',
  async (row) => {
    const [name, other] = row
    const root = `C:\\${name}`
    await warmHere('C:\\Before')
    let go = (): void => undefined
    disk.slow = new Promise((done) => (go = done))
    disk.told = []
    disk.listed = 0
    const index = scan(root)
    await vi.waitFor(() => expect(disk.told).toHaveLength(2))
    const beside = other(root)
    await vi.waitFor(() => expect(disk.listed).toBe(2))
    go()
    await Promise.all([index, beside])
    await warmHere('C:\\Before')
    await other(root)
    await scan(root)
    expect(disk.told.filter((path) => path.endsWith('.md')).sort()).toEqual(['Plan.md', 'Work/Deep.md'])
  },
)
test('a folder is searched by that reader too, and what could not be read is said', async () => {
  expect(await found('tulip')).toEqual({ ended: 'whole', paths: [`${ROOT}\\Plan.md`, `${ROOT}\\Work\\Deep.md`] })
  disk.unread = true
  expect((await found('tulip')).ended).toBe('unread')
  disk.unread = false
  disk.files.set('Work/Deep.md', null)
  expect(await found('tulip')).toEqual({ ended: 'unread', paths: [`${ROOT}\\Plan.md`] })
})
