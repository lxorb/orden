import { expect, test, vi } from 'vitest'
import { EditorState, type EditorView } from '@orden/editor'
import { revealPanel } from '../../workspace/src/api'
import { searched, searchFrom, searchState } from '../src/api'

type Told = (found: { hits: object[]; loose: object[] }) => void
const row = (path: string) => ({ path, name: path, line: 1, text: 'tulip', ranges: [], score: 1 })
const rows = ['/space/Plans.md', '/space/Team.chat', '/space/Trip/Crew.CHAT'].map(row)
const read = (_root: string, _query: unknown, _terms: string[], _limit: number, told: Told) => {
  told({ hits: rows, loose: rows })
  return Promise.resolve('whole')
}
vi.mock('../../platform/src/api', () => ({
  isNative: false,
  internal: { routed: false },
}))
vi.mock('../../workspace/src/api', async (original) => ({ ...(await original<object>()), revealPanel: vi.fn() }))
vi.mock('../../pdf/src/api',() => ({
  papers: () => Promise.resolve({ papersFor: () => Promise.resolve(), searchPapers: () => [row('/space/Team.chat')] }),
}))
vi.mock('../../web-backend/src/api', () => ({
  searchInWorker: (...asked: Parameters<typeof read>) => read(...asked),
}))
vi.mock('../../away/src/api', () => ({
  keptAway: { search: (...asked: Parameters<typeof read>) => read(...asked) },
}))
test('a search of the notes never shows a chat, whatever the notes it reads hand it', async () => {
  const answer = await searched('/space', { kind: 'text', text: 'tulip', fold: true }, 50, [])
  expect(answer).toMatchObject({ ended: 'whole', hits: [{ path: '/space/Plans.md' }, { path: '/space/Plans.md' }] })
})
const selecting = (doc: string, from: number, to: number) =>
  ({ hasFocus: true, state: EditorState.create({ doc, selection: { anchor: from, head: to } }) }) as EditorView
test('a search of the words selected shows the panel at once and asks for what was selected at the press', async () => {
  const view = selecting('a tag:x rest', 1, 8)
  searchFrom(view)
  expect(revealPanel).toHaveBeenCalledExactlyOnceWith('search')
  Object.assign(view, selecting('', 0, 0))
  const search = await searchState()
  expect(search.text).toBe('"tag:x"')
  search.clear()
})
test('a bare caret, several lines and a long passage are no words to search for', async () => {
  const search = await searchState()
  for (const view of [selecting('fox', 1, 1), selecting('one\ntwo', 0, 7), selecting('x'.repeat(300), 0, 300)])
    searchFrom(view)
  expect(search.text).toBe('')
})
test('the panel runs nothing for words too short to be a search', async () => {
  const search = await searchState()
  search.ask('a')
  expect(search.running).toBe(false)
  expect(search.hits).toEqual([])
  search.clear()
})
test('a sort asked for twice is turned around', async () => {
  const search = await searchState()
  search.setSort('name')
  expect(search.ordering).toEqual({ sort: 'name', descending: false })
  search.setSort('name')
  expect(search.ordering).toEqual({ sort: 'name', descending: true })
  search.setSort('relevance')
})
