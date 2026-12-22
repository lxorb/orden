import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorState, type TransactionSpec } from '@codemirror/state'
import { MarkdownParser } from '@lezer/markdown'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { listsNumbered } from './commands'
import { ordenMarkdownExtensions } from './markdown/extensions'

afterEach(() => {
  vi.restoreAllMocks()
})
const listOf = (count: number) => Array.from({ length: count }, (_, i) => `${i + 1}. item`).join('\n')
function stateOf(doc: string): EditorState {
  return EditorState.create({
    doc,
    extensions: [markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }), listsNumbered],
  })
}
function parsedOf(doc: string): EditorState {
  const state = stateOf(doc)
  ensureSyntaxTree(state, doc.length, 10_000)
  return state
}
function outOfTimeAfter(looks: number): void {
  let looked = 0
  vi.spyOn(Date, 'now').mockImplementation(() => (looked++ < looks ? 0 : looked * 1000))
}
const FIRST_A_TASK: TransactionSpec = { changes: { from: 0, to: 3, insert: '- [ ] ' }, userEvent: 'input' }

describe('What the numbering of lists reads', () => {
  test.each<[string, TransactionSpec, number]>([
    ['words made bold', { changes: { from: 7, to: 11, insert: '**item**' } }, 0],
    ['words put in for others', { changes: { from: 7, to: 23, insert: 'x\n2. [x] y' } }, 0],
    ['the first item made a task', FIRST_A_TASK, 40],
    ['the first item gone', { changes: { from: 0, to: 12 } }, 40],
  ])('%s leaves the other items of 400 as they were parsed', (_name, spec, most) => {
    const state = parsedOf(listOf(400).replaceAll('. ', '. [ ] '))
    const parsed = vi.spyOn(MarkdownParser.prototype, 'parseInline')
    expect(state.update(spec).newDoc.toString()).not.toBe(state.doc.toString())
    expect(parsed.mock.calls.length).toBeLessThanOrEqual(most)
  })
  test('a heading that becomes words begins the list below it at one', () => {
    const state = parsedOf('# x\n2. b\n3. c')
    expect(state.update({ changes: { from: 0, to: 2 } }).newDoc.toString()).toBe('x\n1. b\n2. c')
  })
  test('a list the editor has not read to its end is still counted to its end', () => {
    outOfTimeAfter(0)
    const state = stateOf(listOf(400))
    vi.restoreAllMocks()
    const from = state.doc.line(2).from
    const to = state.doc.line(3).from
    expect(state.update({ changes: { from, to } }).newDoc.toString()).toBe(listOf(399))
  })
  test('without the time to read the list it leaves every number alone, never half of them', () => {
    const doc = listOf(40)
    const alone = parsedOf(doc)
      .update({ ...FIRST_A_TASK, filter: false })
      .newDoc.toString()
    const counted = `- [ ] item\n${listOf(39)}`
    const seen = new Set<string>()
    for (let looks = 0; looks < 400; looks += 3) {
      const state = parsedOf(doc)
      outOfTimeAfter(looks)
      const now = state.update(FIRST_A_TASK).newDoc.toString()
      vi.restoreAllMocks()
      expect([alone, counted], `out of time after ${looks} looks at the clock`).toContain(now)
      seen.add(now)
    }
    expect(seen.size).toBe(2)
  })
})
