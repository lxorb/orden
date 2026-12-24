import { beforeEach, expect, test, vi } from 'vitest'
import { type Hit, Matcher } from '@orden/scan/search/match'
import type { Query } from '@orden/scan/search/query'

const NOTE = '/space/Garden.md'
let path = NOTE
let lines: string[] = []
vi.mock('../../web-backend/src/api', async (original) => ({
  ...(await original<typeof import('../../web-backend/src/api')>()),
  searchInWorker: async (
    _root: string,
    query: Query,
    _terms: unknown,
    _most: number,
    found: (batch: { hits: Hit[]; loose: Hit[] }) => void,
  ) =>
    found({
      hits: new Matcher(query).hits({ path, relative: path, name: path, body: lines.join('\n') }, 9),
      loose: [],
    }),
}))
vi.mock('../../pdf/src/api', async (original) => ({
  ...(await original<typeof import('../../pdf/src/api')>()),
  papers: async () => ({ papersFor: async () => undefined, searchPapers: () => [] }),
}))
vi.mock('../../away/src/api', () => ({ keptAway: { search: async () => true } }))
vi.mock('../../scratchpad/src/api', async (original) => ({
  ...(await original<typeof import('../../scratchpad/src/api')>()),
  scratchpadHits: async () => [],
}))
const { workspace } = await import('../../workspace/src/api')
const { search } = await import('./api')
vi.spyOn(workspace, 'noteText').mockImplementation(async () => lines.join('\n'))
const write = vi.spyOn(workspace, 'replaceInNotes')
const searched = async (text: string) => {
  search.ask(text)
  await vi.waitFor(() => expect(search.running).toBe(false))
}
const toggle = (line: number) => {
  const hit = search.found.find((one) => one.line === line)
  if (!hit) throw new Error(`no row for line ${line}`)
  search.toggle(hit)
}
const ticked = () => search.chosen.map((hit) => hit.line)
beforeEach(async () => {
  write.mockClear()
  write.mockImplementation(async (changes) => {
    for (const change of changes) if ('after' in change) lines = change.after.split('\n')
    return changes.length
  })
  workspace.changeSpaces(() => [{ id: 'a', name: 'A', root: '/space' }])
  workspace.activeSpaceId = 'a'
  search.clear()
  search.closeReplace()
  search.toggleReplace()
  search.replacement = 'rose'
  path = NOTE
  lines = ['tulip one', 'tulip two', 'tulip three']
  await searched('tulip')
})
test('a line left out of a replacement is still left out after it, so a second one changes nothing', async () => {
  toggle(1)
  await search.replace()
  expect(lines).toEqual(['rose one', 'tulip two', 'rose three'])
  expect(search.found.map((hit) => hit.text)).toEqual(['tulip two'])
  await search.replace()
  expect(lines).toEqual(['rose one', 'tulip two', 'rose three'])
})
test('of two lines that say the same, only the one left out stays, even when Replace is pressed twice at once', async () => {
  lines = ['tulip', 'tulip']
  await searched('tulip')
  toggle(1)
  const ends: ((count: number) => void)[] = []
  const closing = new Promise<number>((done) => ends.push(done))
  write.mockImplementationOnce((changes) => {
    for (const change of changes) if ('after' in change) lines = change.after.split('\n')
    return closing
  })
  const first = search.replace()
  await vi.waitFor(() => expect(lines).toEqual(['rose', 'tulip']))
  await search.replace()
  ends[0]?.(1)
  await first
  expect(lines).toEqual(['rose', 'tulip'])
  expect(ticked()).toEqual([])
})
test('a line left out stays left out, and only that one, when the note changes elsewhere and is read again', async () => {
  toggle(1)
  lines = ['a new first line', ...lines]
  await searched('tulip')
  expect(ticked()).toEqual([1, 3])
})
test('lines that say the same are all left out when they moved and one of them was', async () => {
  lines = ['tulip', 'tulip', 'tulip three']
  await searched('tulip')
  toggle(1)
  lines = ['a new first line', ...lines]
  await searched('tulip')
  expect(ticked()).toEqual([3])
})
test('a task left out stays left out when it is ticked off', async () => {
  lines = ['- [ ] tulip one', '- [ ] tulip two']
  await searched('tulip')
  toggle(0)
  lines[0] = '- [x] tulip one'
  await searched('tulip')
  expect(ticked()).toEqual([1])
})
test('until the lines of a new question are found, there is nothing to replace', async () => {
  search.ask('one')
  expect(ticked()).toEqual([])
  await search.replace()
  expect(write).not.toHaveBeenCalled()
  await vi.waitFor(() => expect(ticked()).toEqual([0]))
})
test('a new question and a tick put back both take the line in again', async () => {
  toggle(0)
  toggle(1)
  toggle(1)
  expect(ticked()).toEqual([1, 2])
  await searched('tulip ')
  expect(ticked()).toEqual([0, 1, 2])
})
test('a replacement that fails shows its lines again', async () => {
  toggle(1)
  write.mockRejectedValueOnce(new Error('disk full'))
  await expect(search.replace()).rejects.toThrow('disk full')
  expect(search.running).toBe(false)
  expect(ticked()).toEqual([0, 2])
})
test.each([
  ['the field is emptied', () => search.ask('')],
  ['another space is shown', () => search.forSpace('/other')],
])('a replacement still being written when %s lists nothing once it is', async (_when, leave) => {
  let written: (count: number) => void = () => undefined
  write.mockImplementationOnce(() => new Promise((done) => (written = done)))
  const replaced = search.replace()
  await vi.waitFor(() => expect(write).toHaveBeenCalled())
  leave()
  written(3)
  await replaced
  expect(search.hits).toEqual([])
  expect(search.running).toBe(false)
})
test('of two lines that say the same, none is changed when the note moved them and one was left out', async () => {
  lines = ['tulip', 'tulip', 'tulip three']
  await searched('tulip')
  toggle(0)
  lines = ['a new first line', ...lines]
  await search.replace()
  expect(lines).toEqual(['a new first line', 'tulip', 'tulip', 'rose three'])
})
test('a note renamed or deleted while it is listed is listed as it is now, and a line left out of it stays left out', async () => {
  toggle(1)
  path = '/space/Bulbs.md'
  await workspace.fileOps.tell({ op: 'moved', from: NOTE, to: path, kind: 'file', root: '/space' })
  await vi.waitFor(() => expect(search.found.map((hit) => hit.path)).toEqual([path, path, path]))
  expect(ticked()).toEqual([0, 2])
  lines = []
  await workspace.fileOps.tell({ op: 'removed', path, kind: 'file', root: '/space' })
  await vi.waitFor(() => expect(search.found).toEqual([]))
})
test('while replacing, only the lines Replace would change are listed', async () => {
  lines = ['a tulip bed', 'a bed for a tulip']
  await searched('tulip bed')
  expect(ticked()).toEqual([0])
  await search.replace()
  expect(lines).toEqual(['a rose', 'a bed for a tulip'])
  search.closeReplace()
  await vi.waitFor(() => expect(search.found.map((hit) => hit.line)).toEqual([1]))
})
