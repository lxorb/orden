// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorSelection } from '@codemirror/state'
import { type EditorView, runScopeHandlers } from '@codemirror/view'
import '@orden/markdown/eager'
import { renderMarkdown } from '@orden/markdown'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { noRects } from '../test/views'
import { turnBlocksInto } from './block/commands'
import { moveBlock } from './block/move'
import type { BlockShape } from './block/shape'
import { blockAt } from './block/span'
import { createEditor } from './editor'
import { ordenBindings, standardBindings } from './keymap'
import { loadLineCommands } from './line-door'
import { placed } from './paste-place'
import { SharedDoc, undoEdit } from './shared'

const open: EditorView[] = []
beforeAll(async () => {
  noRects()
  await loadLineCommands()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
type Step = (view: EditorView) => unknown
const bound = [...ordenBindings, ...standardBindings]
const command =
  (id: string): Step =>
  (view) =>
    bound.find((one) => one.id === id)?.run(view)
const key =
  (name: string, shiftKey = false): Step =>
  (view) =>
    runScopeHandlers(view, new KeyboardEvent('keydown', { key: name, shiftKey }), 'editor')
const turned =
  (shape: BlockShape): Step =>
  (view) =>
    turnBlocksInto(view, view.state.selection.main.head, shape)
const dragged =
  (share: number): Step =>
  (view) => {
    const { state } = view
    const span = blockAt(state, state.selection.main.head)
    const edit = span && moveBlock(state, span, state.doc.line(1 + Math.floor(share * state.doc.lines)).from)
    if (edit) view.dispatch({ changes: edit.changes })
  }
const pasted =
  (text: string): Step =>
  (view) =>
    view.dispatch(placed(view.state, text), { userEvent: 'input.paste' })
function opened(doc: string, from: number, to = from): EditorView {
  const view = createEditor({ parent: document.body, shared: new SharedDoc(doc) })
  open.push(view)
  ensureSyntaxTree(view.state, doc.length, 10_000)
  view.dispatch({ selection: EditorSelection.range(from, to), userEvent: 'select' })
  return view
}
function after(marked: string, step: Step): string {
  const view = opened(marked.replace('|', ''), marked.indexOf('|'))
  step(view)
  return view.state.doc.toString()
}
const WORD = /w\d+/g
interface Read {
  words: string[]
  items: Set<string>
  marks: number
  runs: number[][]
}
function read(view: EditorView): Read {
  const { doc } = view.state
  const items = new Set<string>()
  const runs: number[][] = []
  let marks = 0
  ensureSyntaxTree(view.state, doc.length, 10_000)?.iterate({
    enter: ({ name, node }) => {
      if (name === 'ListMark') marks++
      if (name === 'ListMark') for (const word of doc.lineAt(node.from).text.match(WORD) ?? []) items.add(word)
      if (name !== 'OrderedList') return
      const own = node.getChildren('ListItem').flatMap((item) => item.getChildren('ListMark'))
      runs.push(own.map((mark) => parseInt(doc.sliceString(mark.from, mark.to))))
    },
  })
  return { words: (doc.toString().match(WORD) ?? []).sort(), items, marks, runs }
}

describe('A numbered list after one of its items changes', () => {
  const list = '1. a|\n2. b\n3. c'
  test.each([
    ['a task', command('paragraph.task'), '- [ ] a\n1. b\n2. c'],
    ['a bullet', command('paragraph.bullet-list'), '- a\n1. b\n2. c'],
    ['plain words', command('paragraph.ordered-list'), 'a\n1. b\n2. c'],
    ['a quote', command('paragraph.quote'), '> 1. a\n2. b\n3. c'],
    ['a heading', command('paragraph.heading-2'), '## a\n1. b\n2. c'],
    ['a task from the block menu', turned('task'), '- [ ] a\n1. b\n2. c'],
    ['gone', command('edit.delete-line'), '1. b\n2. c'],
    ['one below', command('edit.move-line-down'), '1. b\n2. a\n3. c'],
    ['last', dragged(0.99), '1. b\n2. a\n3. c'],
    ['two', command('edit.duplicate-block'), '1. a\n2. a\n3. b\n4. c'],
  ])('counts on when the first is %s', (_name, step, expected) => {
    expect(after(list, step)).toBe(expected)
  })
  test('counts on when Backspace takes the number of the first', () => {
    expect(after('1. |a\n2. b\n3. c', key('Backspace'))).toBe('a\n1. b\n2. c')
  })
  test('begins at one below an item that went into a quote and left its own list behind', () => {
    expect(after('1. a\n2. b|\n   - c\n3. d', command('paragraph.quote'))).toBe('1. a\n> 2. b\n   - c\n1. d')
  })
  test.each([
    ['a parenthesis stays one', '1) a|\n2) b', '- [ ] a\n1) b'],
    ['a nested list', '- x\n  1. a|\n  2. b', '- x\n  - [ ] a\n  1. b'],
    ['a list in a quote', '> x\n>\n> 1. a|\n> 2. b', '> x\n>\n> - [ ] a\n> 1. b'],
    ['numbered tasks', '1. [ ] a\n2. b|\n3. [x] c', '1. [ ] a\n- [ ] b\n1. [x] c'],
    ['an empty item stands apart, as only an item with words may follow words', '1. a|\n2. ', '- [ ] a\n\n1. '],
    ['with room between, the numbers run on', '1. a\n\n2. b|\n\n3. c', '1. a\n\n- [ ] b\n\n2. c'],
  ])('%s', (_name, doc, expected) => {
    expect(after(doc, turned('task'))).toBe(expected)
  })
  test('keeps the number it starts at', () => {
    expect(after('4. a\n5. b|\n6. c', command('edit.delete-line'))).toBe('4. a\n5. c')
    expect(after('4. a|\n5. b\n6. c', command('edit.delete-line'))).toBe('4. b\n5. c')
  })
  test('begins at one inside another item, and the outer list counts on past it', () => {
    expect(after('1. a\n\n2. b|\n\n3. c', key('Tab'))).toBe('1. a\n\n   1. b\n\n2. c')
  })
  test('moves the lines of an item with the width of its number', () => {
    expect(after('8. a|\n9. b\n   - c', command('edit.duplicate-block'))).toBe('8. a\n9. a\n10. b\n    - c')
    const tenth = Array.from({ length: 9 }, (_, i) => `${i + 1}. a`).join('\n')
    expect(after(`${tenth}|\n10. b\n    - c`, command('edit.delete-line'))).toMatch(/\n9\. b\n {3}- c$/)
  })
  test('leaves a line alone that ends before the words of its item do', () => {
    const joined: Step = (view) => view.dispatch({ changes: { from: 6, insert: '\n> 11. b\n>' } })
    expect(after('> 1. a|', joined)).toBe('> 1. a\n> 2. b\n>')
  })
  test('never touches a list whose items stay, nor a number typed by hand', () => {
    expect(after('1. a|\n1. b\n5. c', command('format.bold'))).toBe('1. a****\n1. b\n5. c')
    expect(after('1. a\n10|. b\n3. c', key('Backspace'))).toBe('1. a\n1. b\n3. c')
    const four: Step = (view) => {
      key('Backspace')(view)
      expect(view.state.doc.toString()).toBe('. a\n2. b\n3. c')
      view.dispatch({ changes: { from: 0, insert: '4' }, userEvent: 'input.type' })
    }
    expect(after('1|. a\n2. b\n3. c', four)).toBe('4. a\n2. b\n3. c')
  })
  test('counts in what is pasted between its items, and leaves a list pasted by itself as it was written', () => {
    expect(after('1. a\n2. |b', pasted('7. x\n'))).toBe('1. a\n2. x\n3. b')
    expect(after('|', pasted('1. a\n1. b'))).toBe('1. a\n1. b')
  })
})

const DOCUMENTS = 1400
const SHAPES: BlockShape[] = ['heading2', 'paragraph', 'bullet', 'numbered', 'task', 'quote']
const STEPS: Record<string, Step> = {
  ...Object.fromEntries(
    [
      'paragraph.task',
      'paragraph.task-list',
      'paragraph.bullet-list',
      'paragraph.ordered-list',
      'paragraph.quote',
      'paragraph.body',
      'paragraph.heading-2',
      'paragraph.heading-up',
      'edit.indent',
      'edit.outdent',
      'edit.delete-line',
      'edit.join-lines',
      'edit.sort-lines',
      'edit.reverse-lines',
      'edit.move-line-up',
      'edit.move-line-down',
      'edit.copy-line-down',
      'edit.duplicate-block',
      'edit.move-block-up',
      'edit.move-block-down',
      'edit.insert-line-above',
    ].map((id) => [id, command(id)]),
  ),
  ...Object.fromEntries(SHAPES.map((shape) => [`turn into ${shape}`, turned(shape)])),
  Enter: key('Enter'),
  Backspace: key('Backspace'),
  Tab: key('Tab'),
  'Shift-Tab': key('Tab', true),
  'drag up': dragged(0),
  'drag down': dragged(0.99),
  paste: pasted('1. x\n2. y\n'),
}
const TAKES = 'edit.delete-line'
const JOINS = 'edit.join-lines'
const AT_A_CARET = /Backspace|Enter|drag|paste/
const NOT_IN_QUOTES = /quote|turn into|insert-line-above/
const TO_THE_MARGIN = /heading|paragraph\.quote/
const AT_THE_START = /Backspace|paste/
function randomly(seed: number): () => number {
  let held = seed
  return () => {
    held = (held * 48271) % 2147483647
    return held / 2147483647
  }
}
function listOf(random: () => number, count: { words: number }, indent: string, depth: number): string[] {
  const pick = random()
  const mark = random() < 0.8 ? '.' : ')'
  const first = depth || random() < 0.7 ? 1 : 8
  const box = random() < 0.2 ? '[ ] ' : ''
  const loose = random() < 0.25
  return Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => {
    const marker = pick < 0.75 ? `${first + i}${mark} ` : '- '
    const own = `${indent}${marker}${box}w${count.words++}`
    const inner = indent + ' '.repeat(marker.length)
    const nested = depth < 2 && random() < 0.3 ? listOf(random, count, inner, depth + 1) : []
    return [...(loose && i ? [''] : []), own, ...nested]
  }).flat()
}
function noteOf(random: () => number): string {
  const count = { words: 1 }
  const lines = [...listOf(random, count, '', 0), '', `w${count.words++}`, '', ...listOf(random, count, '', 0)]
  return lines.map((line) => (count.words % 4 ? line : `> ${line}`.trimEnd())).join('\n')
}

describe('Any list command on any list', () => {
  test.each(Object.entries(STEPS))('%s: the other items stay items, counted, and one undo', (name, step) => {
    for (let seed = 1; seed <= DOCUMENTS / Object.keys(STEPS).length; seed++) {
      const random = randomly(seed * 7919)
      const note = noteOf(random)
      const spots = [...note.matchAll(WORD)]
      const first = Math.floor(random() * spots.length)
      const reach = AT_A_CARET.test(name) || random() < 0.6 ? 1 : 1 + Math.floor(random() * 4)
      const picked = spots.slice(first, first + reach)
      const [top, bottom] = [picked[0], picked.at(-1)]
      if (!top || !bottom || (note.startsWith('>') && NOT_IN_QUOTES.test(name))) continue
      const nested = (spot: { index: number }) =>
        / {2}/.test(note.slice(note.lastIndexOf('\n', spot.index), spot.index))
      if (reach > 1 && picked.some(nested)) continue
      if (TO_THE_MARGIN.test(name) && spots.slice(first, first + reach + 1).some(nested)) continue
      const caret = top.index + (AT_THE_START.test(name) || random() < 0.5 ? 0 : top[0].length)
      const view = opened(note, caret, reach > 1 ? bottom.index + 1 : caret)
      const before = read(view)
      step(view)
      const now = read(view)
      const own = new Set(spots.slice(first, first + (name === JOINS ? reach + 1 : reach)).map(([word]) => word))
      const said = `${name}, seed ${seed}, at ${[...own].join(' ')}\n${note}\n=>\n${view.state.doc.toString()}`
      for (const word of before.items) if (!own.has(word)) expect(now.items, `${word}: ${said}`).toContain(word)
      expect(renderMarkdown(view.state.doc.toString()).split('<li').length - 1, said).toBe(now.marks)
      const kept = name === TAKES ? before.words.filter((word) => !own.has(word)) : before.words
      expect([...new Set(now.words)], said).toEqual(kept)
      for (const run of now.runs) expect(run, said).toEqual(run.map((_, i) => (run[0] ?? 0) + i))
      if (view.state.doc.toString() !== note) undoEdit(view)
      expect(view.state.doc.toString(), said).toBe(note)
      open.pop()?.destroy()
    }
  })
})
