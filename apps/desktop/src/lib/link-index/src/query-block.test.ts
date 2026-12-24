import { beforeEach, describe, expect, test } from 'vitest'
import { providePort } from '@orden/contracts'
import { serveLinks } from './services'
import type { Hit } from '@orden/scan/search/match'
import { answerOf, type Ended } from '@orden/scan/search/query'

const asked: { query: unknown; excluded: unknown }[] = []
let answering: Hit[] = []
let ended: Ended = 'whole'
serveLinks({
  search: (_root, query, _most, excluded) => {
    asked.push({ query, excluded })
    return Promise.resolve(answerOf(ended, answering))
  },
})
providePort('workspace.notes', {
  documentAt: () => null,
  leftOut: () => ['Archive', 'AGENTS.md'],
  openAt: () => Promise.resolve(),
  toggleTaskAt: () => Promise.resolve(),
  settled: () => Promise.resolve(),
  changeText: () => Promise.resolve({ kind: 'left', before: '', after: '' }),
})
const { queryRowsHtml } = await import('./query-block')
const hit = (over: Partial<Hit> = {}): Hit => ({
  path: '/space/Plan.md',
  name: 'Plan.md',
  line: 3,
  text: 'the plan itself',
  ranges: [{ from: 4, to: 8 }],
  ...over,
})
const answered = (code: string) => queryRowsHtml(code, 'Nothing found', '/space')
beforeEach(() => {
  asked.length = 0
  answering = []
  ended = 'whole'
})
test('a fence of a note in no space reads none', async () => {
  await expect(queryRowsHtml('plan', 'Nothing found', null)).resolves.toBeNull()
  expect(asked).toEqual([])
})
describe('what a fence answers with', () => {
  test('is the search panel s rows, a word over each note', async () => {
    answering = [hit(), hit({ line: 9, text: 'and the plan again', ranges: [] })]
    const html = (await answered('plan')) ?? ''
    expect(html).toContain('class="orden-section"')
    expect(html).toContain('Plan<span>2</span>')
    expect(html).toContain('class="orden-row is-short"')
    expect(html).toContain('data-path="/space/Plan.md"')
    expect(html).toContain('data-line="3"')
    expect(html).toContain('<mark>plan</mark>')
  })
  test('and says so plainly when there is nothing', async () => {
    expect(await answered('plan')).toContain('Nothing found')
  })
  test('and says that a search ended slow, with rows or without', async () => {
    ended = 'slow'
    const none = '<p class="orden-query-none">Pattern too slow to search</p>'
    expect(await answered('plan')).toBe(`<div class="orden-query">${none}</div>`)
    answering = [hit()]
    expect(await answered('plan')).toContain(`${none}<p class="orden-section">`)
  })
  test('and nothing at all for a fence with no query in it', async () => {
    expect(await answered('   \n  ')).toBeNull()
    expect(asked).toHaveLength(0)
  })
  test('and reads a query written over two lines as one', async () => {
    await answered('tag:work\n-path:archive')
    expect(asked).toHaveLength(1)
    expect(JSON.stringify(asked[0]?.query)).toContain('archive')
  })
  test('and leaves out what the space leaves out', async () => {
    await answered('plan')
    expect(asked[0]?.excluded).toEqual(['Archive', 'AGENTS.md'])
  })
  test('and groups a note s lines under its name once', async () => {
    answering = [hit(), hit({ line: 4 }), hit({ path: '/space/Ink.md', name: 'Ink.md' })]
    const html = (await answered('plan')) ?? ''
    expect(html.match(/orden-section/g)).toHaveLength(2)
  })
  test('and shows only a handful of lines from any one note', async () => {
    answering = Array.from({ length: 20 }, (_one, index) => hit({ line: index }))
    const html = (await answered('plan')) ?? ''
    expect(html.match(/orden-row/g)).toHaveLength(5)
  })
})
describe('what a note says', () => {
  test('is text, never markup, in the line', async () => {
    answering = [hit({ text: 'plan <img src=x onerror=alert(1)>', ranges: [] })]
    const html = (await answered('plan')) ?? ''
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img')
  })
  test('and in the name over it', async () => {
    answering = [hit({ name: '<script>.md', ranges: [] })]
    const html = (await answered('plan')) ?? ''
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
  test('and in the path a row carries, quotes and all', async () => {
    answering = [hit({ path: '/space/a"b.md', ranges: [] })]
    const html = (await answered('plan')) ?? ''
    expect(html).toContain('data-path="/space/a&quot;b.md"')
  })
  test('and inside what is marked as well', async () => {
    answering = [hit({ text: '<b>plan</b>', ranges: [{ from: 0, to: 3 }] })]
    const html = (await answered('plan')) ?? ''
    expect(html).not.toContain('<b>')
  })
})
describe('a row whose line is a task', () => {
  test('shows the words rather than the marker, and a box in front of them', async () => {
    answering = [hit({ text: '- [ ] write the plan', ranges: [] })]
    const html = (await answered('plan')) ?? ''
    expect(html).toContain('class="orden-checkbox" data-task')
    expect(html).toContain('>write the plan<')
    expect(html).not.toContain('- [ ]')
  })
  test('and the box names its task, so a tick after the note changed finds it or nothing', async () => {
    answering = [hit({ text: '- [ ] write the plan', ranges: [] })]
    const { taskHash } = await import('@orden/bases')
    expect((await answered('plan')) ?? '').toContain(`data-hash="${taskHash('write the plan')}"`)
  })
  test('and a box that is ticked says so', async () => {
    answering = [hit({ text: '- [x] read the paper', ranges: [] })]
    expect((await answered('plan')) ?? '').toMatch(/data-line="3" data-hash="\w+" checked/)
  })
  test('and the emphasis moves along with the words', async () => {
    answering = [hit({ text: '- [ ] write the plan', ranges: [{ from: 16, to: 20 }] })]
    expect((await answered('plan')) ?? '').toContain('<mark>plan</mark>')
  })
})
