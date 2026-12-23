import { expect, test, vi } from 'vitest'
import type { FuzzyHit } from '@orden/scan/search/fuzzy'
import type { Hit } from '@orden/scan/search/match'

type Told = (found: { hits: Hit[]; loose: FuzzyHit[] }) => void
const guess = (path: string, score: number): FuzzyHit => ({
  path,
  name: path,
  line: 1,
  text: 'tulpi',
  ranges: [],
  score,
})
const hit = (path: string): Hit => ({ path, name: path, line: 1, text: 'tulip', ranges: [] })
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isNative: false,
  internal: { routed: false },
}))
vi.mock('../../pdf/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../pdf/src/api')>()),
  papers: () => Promise.resolve({ papersFor: () => Promise.resolve(), searchPapers: () => [] }),
}))
vi.mock('../../web-backend/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../web-backend/src/api')>()),
  searchInternal: () => Promise.resolve(false),
  searchInWorker: (_root: string, _query: unknown, _terms: string[], limit: number, told: Told) => {
    told({
      hits: [hit('/space/Here.md')],
      loose: [guess('/space/a.md', 5), guess('/space/b.md', 1)].slice(0, limit),
    })
    return Promise.resolve('whole')
  },
}))
let asking = (_told: Told): Promise<string> => Promise.resolve('whole')
vi.mock('../../away/src/api', () => ({
  keptAway: {
    search: (_root: string, _query: unknown, _terms: string[], limit: number, told: Told) => {
      told({
        hits: [],
        loose: [guess('/space/away1.md', 9), guess('/space/away2.md', 2)].slice(0, limit),
      })
      told({
        hits: [],
        loose: [guess('/space/away3.md', 7), guess('/space/away4.md', 0)].slice(0, limit),
      })
      return asking(told)
    },
  },
}))
await import('../../workspace/src/api')
const { searched, searchSpace } = await import('./space')
test('an answer calls its hits all of them only after a search that ended whole, in time and without a fault', async () => {
  const ask = (within?: number) => searched('/space', { kind: 'any', of: [] }, 9, [], within)
  const hits = [hit('/space/Here.md')]
  expect(await ask()).toEqual({ ended: 'whole', hits })
  asking = () => Promise.resolve('slow')
  expect(await ask()).toEqual({ ended: 'slow', some: hits })
  asking = () => Promise.reject(new Error('gone'))
  expect(await ask()).toEqual({ ended: 'unread', some: hits })
  let late: () => void = () => undefined
  asking = (told) =>
    new Promise((done) => {
      late = () => {
        told({ hits: [hit('/space/Late.md')], loose: [] })
        done('whole')
      }
    })
  const early = await ask(20)
  late()
  expect(early).toEqual({ ended: 'unread', some: hits })
  asking = () => Promise.resolve('whole')
})
test('a search in a browser that keeps some notes away shows the best guesses of all the notes together, no more of them than of its own and none that is a chat', async () => {
  const hits: string[] = []
  const loose: string[] = []
  asking = (told) => {
    told({ hits: [], loose: [guess('/space/Team.chat', 10)] })
    return Promise.resolve('whole')
  }
  await searchSpace('/space', { kind: 'term', text: 'tulip' } as never, ['tulip'], 4, (found) => {
    hits.push(...found.hits.map((one) => one.path))
    loose.push(...found.loose.map((one) => one.path))
  })
  expect(hits).toEqual(['/space/Here.md'])
  expect(loose).toEqual(['/space/away1.md', '/space/away3.md', '/space/a.md'])
})
