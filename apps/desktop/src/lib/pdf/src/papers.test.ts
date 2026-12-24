import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Matcher } from '@orden/scan/search/match'
import { parseQuery } from '@orden/scan/search/query'
import type { PaperText } from './text-cache'

const store = vi.hoisted(() => ({
  records: new Map<string, string>(),
  reading: null as ((path: string) => void) | null,
}))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const at = args.path as string
    switch (command) {
      case 'read_paper_text': {
        const content = store.records.get(at) ?? ''
        store.reading?.(at)
        return Promise.resolve(content)
      }
      case 'write_paper_text': {
        const content = args.content as string
        if (content) store.records.set(at, content)
        else store.records.delete(at)
        return Promise.resolve(undefined)
      }
      case 'list_paper_texts':
        return Promise.resolve([...store.records].map(([path, content]) => ({ path, size: content.length })))
      default:
        return Promise.reject(new Error(`no such command: ${command}`))
    }
  },
}))
const ROOT = '/space'
const INK = `${ROOT}/papers/Ink.pdf`
const NOTE = `${ROOT}/Lecture.pages`
const LECTURE = `${ROOT}/Lecture.pages.pdf`
let index: typeof import('./papers')
async function restarted() {
  vi.resetModules()
  index = await import('./papers')
}
const found = (source: string, excluded: readonly string[] = [], root = ROOT, limit = 20) =>
  index.searchPapers(root, new Matcher(parseQuery(source)), limit, excluded)
const paths = (source: string, root = ROOT) => found(source, [], root).map((hit) => hit.path)
const list = (files: Record<string, number>, root = ROOT) => index.papersListed(root, new Map(Object.entries(files)))
const wordsOf = (path: string, modified: number, pages: [number, string][]): PaperText => ({
  path,
  hash: 'h',
  modified,
  pages,
  characters: pages.reduce((sum, [, text]) => sum + text.length, 0),
})
async function read(pages: Record<string, [number, string][]>, root = ROOT) {
  await list(Object.fromEntries(Object.keys(pages).map((path) => [path, 1])), root)
  for (const paper of index.papersUnread(root)) {
    await index.paperRead(paper, wordsOf(paper.path, 1, pages[paper.path] ?? []))
  }
}
beforeEach(async () => {
  store.records.clear()
  store.reading = null
  await restarted()
})
describe('a search in the papers of a space', () => {
  beforeEach(() =>
    read({
      [INK]: [
        [1, 'a study of ink on paper, ink and its wear'],
        [2, '  '],
        [4, 'the kestrel hangs on the wind above the field'],
      ],
      [LECTURE]: [[1, 'entropy of a closed system']],
    }),
  )
  test('answers once for each page with the words, in the order of the pages', () => {
    expect(found('ink').map((hit) => hit.page)).toEqual([1])
    expect(found('file:Ink').map((hit) => hit.page)).toEqual([1, 4])
    expect(found('kestrel -wind')).toEqual([])
    expect(found('file:Ink', [], ROOT, 1)).toHaveLength(1)
  })
  test('shows the words around the match, with the match marked in them', () => {
    const [hit] = found('kestrel')
    const range = hit?.ranges[0]
    expect(hit).toMatchObject({ path: INK, name: 'Ink.pdf', page: 4 })
    expect(hit?.text.slice(range?.from, range?.to)).toBe('kestrel')
  })
  test('names the paper of a notebook as its note', () => {
    expect(found('entropy')[0]?.name).toBe('Lecture.pages')
  })
  test('leaves out what the space leaves out, and what another space holds', () => {
    expect(found('kestrel', ['papers'])).toEqual([])
    expect(found('kestrel', ['papers/Ink.pdf'])).toEqual([])
    expect(found('kestrel', ['paper'])).toHaveLength(1)
    expect(found('kestrel', [], '/spa')).toEqual([])
  })
})
describe('the words of a paper after a restart', () => {
  beforeEach(async () => {
    await read({ [INK]: [[3, 'a study of ink']] })
    await restarted()
  })
  test('answer before the files are listed, and after a list with the same file', async () => {
    await index.papersFor(ROOT)
    expect(paths('ink')).toEqual([INK])
    await list({ [INK]: 1 })
    expect(paths('ink')).toEqual([INK])
    expect([...index.papersUnread(ROOT)]).toEqual([])
  })
  test('answer no more once the list says the file was written since, however the two cross', async () => {
    await index.papersFor(ROOT)
    await list({ [INK]: 2 })
    expect(paths('ink')).toEqual([])
    await restarted()
    await list({ [INK]: 2 })
    await index.papersFor(ROOT)
    expect(paths('ink')).toEqual([])
    await restarted()
    store.reading = () => {
      store.reading = null
      void list({ [INK]: 2 })
    }
    await index.papersFor(ROOT)
    expect(paths('ink')).toEqual([])
    expect([...index.papersUnread(ROOT)].map((one) => one.path)).toEqual([INK])
  })
  test('are forgotten once the list has the file no more, those of another space stay', async () => {
    await read({ '/other/Talk.pdf': [[1, 'ink again']] }, '/other')
    await list({})
    expect([...store.records.keys()]).toEqual(['/other/Talk.pdf'])
    expect(paths('ink', '/other')).toEqual(['/other/Talk.pdf'])
  })
  test('answer in the space shown though the papers of another fill the memory', async () => {
    const full = 'x'.repeat(1_900_000)
    await read({ '/other/A.pdf': [[1, full]], '/other/B.pdf': [[1, full]], '/other/C.pdf': [[1, full]] }, '/other')
    await index.papersFor(ROOT)
    expect(paths('ink')).toEqual([INK])
  })
})
describe('a paper moved or deleted', () => {
  const WEEK = `${ROOT}/Week`
  const pages: [number, string][] = [[1, 'entropy of a closed system']]
  test.each([
    ['renamed with its note', NOTE, `${ROOT}/Physics.pages`, `${ROOT}/Physics.pages.pdf`, ROOT],
    ['moved to another space', NOTE, '/other/Lecture.pages', '/other/Lecture.pages.pdf', '/other'],
    ['in a space renamed', ROOT, '/renamed', '/renamed/Lecture.pages.pdf', '/renamed'],
  ])('%s is found where it went, at once and after a restart', async (_how, from, to, there, root) => {
    await read({ [LECTURE]: pages })
    index.paperMoved(from, to)
    expect(paths('entropy', root)).toEqual([there])
    await vi.waitFor(() => expect([...store.records.keys()]).toEqual([there]))
    await restarted()
    index.paperMoved(there, `${there}.pdf`)
    await index.papersFor(root)
    await vi.waitFor(() => expect(store.records.size).toBe(1))
    await restarted()
    await index.papersFor(root)
    expect(paths('entropy', root)).toEqual([`${there}.pdf`])
  })
  test.each([
    ['with its note', LECTURE, NOTE],
    ['with its folder', `${WEEK}/Ink.pdf`, WEEK],
  ])('deleted %s is found no more, and its words are gone from the store', async (_how, path, gone) => {
    await read({ [path]: pages })
    index.paperGone(gone)
    expect(found('entropy')).toEqual([])
    await vi.waitFor(() => expect(store.records.size).toBe(0))
  })
  test('while its words are read back does not come back under the old name', async () => {
    await read({ [LECTURE]: pages })
    await restarted()
    store.reading = () => {
      store.reading = null
      index.paperMoved(NOTE, `${ROOT}/Physics.pages`)
    }
    await index.papersFor(ROOT)
    await vi.waitFor(() => expect([...store.records.keys()]).toEqual([`${ROOT}/Physics.pages.pdf`]))
    expect(paths('entropy')).not.toContain(LECTURE)
  })
  test('while it is read keeps its words under the new name, and deleted keeps none', async () => {
    await list({ [LECTURE]: 1, [INK]: 1 })
    const [lecture, ink] = [...index.papersUnread(ROOT)]
    if (!lecture || !ink) throw new Error('not listed')
    index.paperMoved(NOTE, `${ROOT}/Physics.pages`)
    index.paperGone(INK)
    await index.paperRead(lecture, wordsOf(LECTURE, 1, pages))
    await index.paperRead(ink, wordsOf(INK, 1, pages))
    expect(paths('entropy')).toEqual([`${ROOT}/Physics.pages.pdf`])
    expect([...store.records.keys()]).toEqual([`${ROOT}/Physics.pages.pdf`])
  })
})
test('a file listed anew where one was just moved away or deleted is read, though the store is still at work', async () => {
  await read({ [INK]: [[1, 'ink']], [LECTURE]: [[1, 'entropy']] })
  const moved = `${ROOT}/Moved.pdf`
  index.paperMoved(INK, moved)
  index.paperGone(LECTURE)
  await list({ [INK]: 5, [moved]: 1, [LECTURE]: 2 })
  expect([...index.papersUnread(ROOT)].map((one) => [one.path, one.modified])).toEqual([
    [INK, 5],
    [LECTURE, 2],
  ])
  expect(paths('ink')).toEqual([moved])
})
test('what is held is told: how many papers, how many characters', async () => {
  const told: unknown[] = []
  await read({ [INK]: [[1, 'ink']] })
  index.hearPapers((held) => told.push(held))
  index.paperGone(INK)
  expect(told).toEqual([
    { papers: 1, characters: 3, cap: 4_000_000 },
    { papers: 0, characters: 0, cap: 4_000_000 },
  ])
})
