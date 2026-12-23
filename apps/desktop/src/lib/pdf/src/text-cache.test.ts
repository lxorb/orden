import { beforeEach, expect, test, vi } from 'vitest'

const store = vi.hoisted(() => ({ records: new Map<string, string>() }))
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    const path = args.path as string
    switch (command) {
      case 'read_paper_text':
        return Promise.resolve(store.records.get(path) ?? '')
      case 'write_paper_text':
        if (args.content) store.records.set(path, args.content as string)
        else store.records.delete(path)
        return Promise.resolve(undefined)
      default:
        return Promise.resolve([...store.records].map(([at, content]) => ({ path: at, size: content.length })))
    }
  },
}))
const { keepPaperText, paperText } = await import('./text-cache')
const { forReader } = await import('../../platform/src/api')
const PAPER = forReader('/space/papers/Ink.pdf')
const record = (path: string, text: string) => ({
  path,
  hash: 'abc',
  modified: 10,
  pages: [[1, text]] as [number, string][],
  characters: text.length,
})
beforeEach(() => store.records.clear())
test('the words kept of a paper come back for the bytes they were read from, and for no others', async () => {
  await keepPaperText(record(PAPER, 'ink'))
  expect(await paperText(PAPER, 'abc')).toEqual(record(PAPER, 'ink'))
  expect(await paperText(PAPER, 'def')).toBeNull()
})
test('a record that is not one reads as nothing', async () => {
  expect(await paperText(PAPER)).toBeNull()
  store.records.set(PAPER, 'not json at all')
  expect(await paperText(PAPER)).toBeNull()
  store.records.set(PAPER, JSON.stringify({ path: PAPER, hash: 'abc' }))
  expect(await paperText(PAPER)).toBeNull()
})
test('the largest go when the store holds more than it may, never the one just kept', async () => {
  await keepPaperText(record('/space/Small.pdf', 'ink'))
  await keepPaperText(record('/space/Big.pdf', 'a'.repeat(9_000_000)))
  await keepPaperText(record('/space/New.pdf', 'b'.repeat(9_100_000)))
  expect([...store.records.keys()]).toEqual(['/space/Small.pdf', '/space/New.pdf'])
})
