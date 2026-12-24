import { expect, test, vi } from 'vitest'
import { search, searched } from '../src/api'

type Told = (found: { hits: object[]; loose: object[] }) => void
const row = (path: string) => ({ path, name: path, line: 1, text: 'tulip', ranges: [], score: 1 })
const rows = ['/space/Plans.md', '/space/Team.chat', '/space/Trip/Crew.CHAT'].map(row)
const read = (_root: string, _query: unknown, _terms: string[], _limit: number, told: Told) => {
  told({ hits: rows, loose: rows })
  return Promise.resolve('whole')
}
vi.mock('../../platform/src/api', async (actual) => ({
  ...(await actual<object>()),
  isNative: false,
  internal: { routed: false },
}))
vi.mock('../../pdf/src/api', async (actual) => ({
  ...(await actual<object>()),
  papers: () => Promise.resolve({ papersFor: () => Promise.resolve(), searchPapers: () => [row('/space/Team.chat')] }),
}))
vi.mock('../../web-backend/src/api', async (actual) => ({
  ...(await actual<object>()),
  searchInWorker: (...asked: Parameters<typeof read>) => read(...asked),
}))
vi.mock('../../away/src/api', () => ({
  keptAway: { search: (...asked: Parameters<typeof read>) => read(...asked) },
}))
test('a search of the notes never shows a chat, whatever the notes it reads hand it', async () => {
  const answer = await searched('/space', { kind: 'text', text: 'tulip', fold: true }, 50, [])
  expect(answer).toMatchObject({ ended: 'whole', hits: [{ path: '/space/Plans.md' }, { path: '/space/Plans.md' }] })
})
test('the panel runs nothing for words too short to be a search', () => {
  search.ask('a')
  expect(search.running).toBe(false)
  expect(search.hits).toEqual([])
  search.clear()
})
test('a sort asked for twice is turned around', () => {
  search.setSort('name')
  expect(search.ordering).toEqual({ sort: 'name', descending: false })
  search.setSort('name')
  expect(search.ordering).toEqual({ sort: 'name', descending: true })
  search.setSort('relevance')
})
