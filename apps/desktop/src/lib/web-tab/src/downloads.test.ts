import { beforeEach, expect, test, vi } from 'vitest'

const asked: { command: string; id: unknown }[] = []
let earlier: unknown[] = []
let gone = false
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args?: Record<string, unknown>) => {
    asked.push({ command, id: args?.id })
    if (command === 'web_downloads') return Promise.resolve(earlier)
    if (command === 'web_download_open' && gone) return Promise.reject(new Error('gone'))
    return Promise.resolve(undefined)
  },
}))
const unread: string[] = []
vi.mock('../../workspace/src/api', () => ({
  notices: () => Promise.resolve({ unread: { say: (path: string) => unread.push(path) } }),
}))
const shown: unknown[] = []
vi.mock('../../pdf/src/api', () => ({
  handed: () => Promise.resolve({ showPdfs: (paths: unknown) => Promise.resolve(shown.push(paths)) }),
}))
const revealed: string[] = []
vi.mock('../../files-out/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../files-out/src/api')>()),
  reveal: (path: string) => {
    revealed.push(path)
    return Promise.resolve()
  },
}))
const { downloads, merged, progressOf, readDownload } = await import('./downloads.svelte')
beforeEach(() => {
  asked.length = 0
  shown.length = 0
  revealed.length = 0
  earlier = []
  downloads.list = []
})
type Download = NonNullable<ReturnType<typeof readDownload>>
function one(id: number, change: Partial<Download> = {}): Download {
  return {
    id,
    tab: 'tab-1',
    url: `https://moodle.example/pluginfile.php/${String(id)}/slides.pdf`,
    name: `slides (${String(id)}).pdf`,
    path: `/home/me/Downloads/slides (${String(id)}).pdf`,
    state: 'going',
    received: 0,
    total: null,
    ...change,
  }
}
test('what the crate sends is read, and nothing else is', () => {
  expect(
    readDownload({
      id: 3,
      tab: 't',
      url: 'https://a.example/f',
      name: 'f.pdf',
      path: '/d/f.pdf',
      state: 'done',
      received: 10,
      total: 10,
    }),
  ).toEqual({
    id: 3,
    tab: 't',
    url: 'https://a.example/f',
    name: 'f.pdf',
    path: '/d/f.pdf',
    state: 'done',
    received: 10,
    total: 10,
  })
  const said = { id: 1, tab: 't', url: 'u', name: 'n', path: '/d/n', state: 'going', total: null }
  expect(readDownload(said)?.total).toBeNull()
  expect(readDownload({ ...said, state: 'lost' })).toBeNull()
  expect(readDownload({ ...said, id: '1' })).toBeNull()
  expect(readDownload({ ...said, path: undefined })).toBeNull()
  expect(readDownload(null)).toBeNull()
  expect(readDownload('done')).toBeNull()
})
test('a new download goes at the end and a known one stays where it is', () => {
  const list = merged(merged([], one(1)), one(2))
  expect(list.map((each) => each.id)).toEqual([1, 2])
  const moved = merged(list, one(1, { received: 5, total: 10 }))
  expect(moved.map((each) => each.id)).toEqual([1, 2])
  expect(moved[0]?.received).toBe(5)
})
test('the end of a download is the last word about it', () => {
  const done = merged([one(1)], one(1, { state: 'done', received: 10, total: 10 }))
  const late = merged(done, one(1, { received: 7, total: 10 }))
  expect(late[0]?.state).toBe('done')
  expect(late[0]?.received).toBe(10)
})
test('a download the reader stopped leaves the list', () => {
  const list = merged([one(1), one(2)], one(1, { state: 'cancelled' }))
  expect(list.map((each) => each.id)).toEqual([2])
})
test('the ring says how far everything still going has got', () => {
  expect(progressOf([])).toBeNull()
  expect(progressOf([one(1, { state: 'done', total: 5, received: 5 })])).toBeNull()
  expect(progressOf([one(1)])).toBe('unknown')
  expect(
    progressOf([
      one(1, { received: 1, total: 4 }),
      one(2, { received: 3, total: 4 }),
      one(3, { state: 'done', received: 100, total: 100 }),
    ]),
  ).toBe(0.5)
})
test('the store says which report is a download starting', () => {
  expect(downloads.heard(one(10))).toBe(true)
  expect(downloads.heard(one(10, { received: 4, total: 8 }))).toBe(false)
  expect(downloads.list.find((each) => each.id === 10)?.received).toBe(4)
})
test('a row goes back to the crate by id, never by a path, and shows in its folder where the crate says it lies', async () => {
  await downloads.open(one(4, { path: '/home/me/Downloads/setup.exe' }))
  await downloads.show(one(4))
  await downloads.cancel(4)
  expect(asked).toEqual([
    { command: 'web_download_open', id: 4 },
    { command: 'web_download_cancel', id: 4 },
  ])
  expect(revealed).toEqual(['/home/me/Downloads/slides (4).pdf'])
  expect(shown).toEqual([])
})
test('a download of any kind whose file is gone is said to be unreadable, and nothing is opened', async () => {
  gone = true
  const paths = ['/d/a.zip', '/d/a.pdf', '/d/a.md', '/d/a.html']
  for (const path of paths) await downloads.open(one(4, { path }))
  gone = false
  expect(unread).toEqual(paths)
  expect(shown).toEqual([])
})
test('a report on its way when the reader stopped a download does not bring it back', () => {
  downloads.heard(one(20))
  downloads.heard(one(20, { state: 'cancelled' }))
  expect(downloads.heard(one(20, { received: 5 }))).toBe(false)
  expect(downloads.list.some((each) => each.id === 20)).toBe(false)
})
test('the downloads of earlier runs come back once, in order, without a notice each', async () => {
  downloads.list = [one(40, { state: 'going' })]
  earlier = [
    one(38, { state: 'done', received: 9, total: 9 }),
    one(39, { state: 'failed' }),
    one(40, { state: 'done' }),
    { id: 'nope' },
  ]
  await downloads.load()
  expect(downloads.list.map((each) => [each.id, each.state])).toEqual([
    [38, 'done'],
    [39, 'failed'],
    [40, 'going'],
  ])
  await downloads.load()
  expect(downloads.list).toHaveLength(3)
})
