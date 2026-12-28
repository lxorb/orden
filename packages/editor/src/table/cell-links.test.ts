// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { describe, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { tableCell } from '../../test/cells'
import { editLink, removeLink } from '../link-edit'
import { trustedMarkupEffect } from '../markup'
import { type PlacedIndex, type NoteJump, setNoteIndex } from '../wikilink/notes'
import { shownInSource } from './draw'
import { tableLinkAt } from './widget'

const note = (path: string) => ({ path, name: path.slice(0, -3), headings: [], blocks: [], aliases: [] })
const SPACE: PlacedIndex = {
  notes: [note('Plan.md'), note('Today.md')],
  files: ['paper.pdf'],
  path: 'Today.md',
  source: () => 'names',
  read: () => Promise.resolve('# Plan\n\nPlan words.\n'),
}
function editorOf(cell: HTMLElement): EditorView {
  const editor = cell.closest<HTMLElement>('.cm-editor')
  const view = editor && EditorView.findFromDOM(editor)
  if (!view) throw new Error('no editor')
  return view
}
function drawn(source: string, options: { readOnly?: boolean } = {}, below = '') {
  const jumps: NoteJump[] = []
  const links: string[] = []
  const tags: string[] = []
  const cell = tableCell(
    source,
    {
      notes: SPACE,
      openNote: (jump) => void jumps.push(jump),
      openLink: (href) => void links.push(href),
      openTag: (tag) => void tags.push(tag),
      ...options,
    },
    below,
  )
  const view = editorOf(cell)
  cell.tabIndex = 0
  return { cell, view, jumps, links, tags }
}
const anchorIn = (cell: HTMLElement): HTMLElement => {
  const found = cell.querySelector<HTMLElement>('a')
  if (!found) throw new Error('no link')
  return found
}
function press(target: Element, keys: MouseEventInit = {}) {
  const all = { bubbles: true, cancelable: true, button: 0, ...keys }
  target.dispatchEvent(new MouseEvent('mousedown', all))
  target.dispatchEvent(new MouseEvent('mouseup', all))
}
const HELD = { ctrlKey: true, metaKey: true }
describe('a link drawn in a cell', () => {
  test.each([
    ['[[Plan]]', { path: 'Plan.md', heading: null }],
    ['[[Plan#Part\\|said]]', { path: 'Plan.md', heading: 'Part' }],
    ['![[Plan]]', { path: 'Plan.md', heading: null }],
    ['[w](Plan.md#Part)', { path: 'Plan.md', heading: 'Part' }],
    ['[[New one]]', { path: null, target: 'New one' }],
    ['[here](#Part)', { path: 'Today.md', heading: 'Part' }],
    ['[[paper.pdf#page=3]]', { path: 'paper.pdf', page: 3 }],
  ])('%s opens as it does in the note', (source, wanted) => {
    const { cell, jumps } = drawn(source)
    press(anchorIn(cell), HELD)
    press(anchorIn(cell), { button: 1 })
    expect(jumps).toMatchObject([wanted, wanted])
    expect(cell.textContent).not.toContain('[')
  })
  test.each([
    ['[w](https://x.test)', 'https://x.test'],
    ['www.example.com', 'https://www.example.com'],
    ['a@b.test', 'mailto:a@b.test'],
  ])('%s opens its address', (source, wanted) => {
    const { cell, links } = drawn(source)
    press(anchorIn(cell), HELD)
    expect(links).toEqual([wanted])
  })
  test('is edited by a plain press, and opened by one where the note is read-only', () => {
    const { cell, jumps } = drawn('[[Plan]]')
    press(anchorIn(cell))
    expect([cell.textContent, jumps]).toEqual(['[[Plan]]', []])
    const locked = drawn('[[Plan]]', { readOnly: true })
    press(anchorIn(locked.cell))
    expect(locked.jumps).toMatchObject([{ path: 'Plan.md' }])
  })
  test('a tag searches', () => {
    const { cell, tags } = drawn('#work/now')
    press(anchorIn(cell), HELD)
    expect(tags).toEqual(['work/now'])
  })
  test('a footnote leads to its words', () => {
    const { cell, view } = drawn('words[^1]', {}, '[^1]: Said below.')
    press(anchorIn(cell))
    expect(view.state.sliceDoc(view.state.selection.main.head)).toMatch(/^Said below/)
  })
  test('looks missing until its note is there', () => {
    const { cell, view } = drawn('[[New one]]')
    expect(anchorIn(cell).classList.contains('is-missing')).toBe(true)
    setNoteIndex(view, { ...SPACE, notes: [...SPACE.notes, note('New one.md')] })
    expect(anchorIn(cell).classList.contains('is-missing')).toBe(false)
  })
  test('is changed and removed from its menu', () => {
    const { cell, view } = drawn('see [[Plan\\|the plan]] now')
    const link = tableLinkAt(anchorIn(cell))
    expect(link?.jump).toMatchObject({ path: 'Plan.md' })
    if (!link?.parts) throw new Error('no parts')
    link.run(editLink(link.parts.from))
    expect(getSelection()?.toString()).toMatch(/^Plan/)
    cell.blur()
    link.run(removeLink(link.parts.from))
    expect(view.state.doc.toString()).toContain('| see the plan now |')
  })
  test('stays drawn under a press of the right button, so its menu knows it', () => {
    const { cell } = drawn('[[Plan]] words')
    const right = () => new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 })
    expect([anchorIn(cell).dispatchEvent(right()), cell.dispatchEvent(right())]).toEqual([false, true])
  })
  test('shows its card beside the link while the modifier is held', async () => {
    vi.useFakeTimers()
    try {
      const { cell } = drawn('[[Plan]]')
      window.dispatchEvent(new KeyboardEvent('keydown', HELD))
      const move = { bubbles: true, clientX: 1, clientY: 1 }
      anchorIn(cell).dispatchEvent(new MouseEvent('mouseover', move))
      anchorIn(cell).dispatchEvent(new MouseEvent('mousemove', move))
      await vi.advanceTimersByTimeAsync(700)
      expect(document.querySelector('.orden-note-preview')?.textContent).toContain('Plan')
      cell.dispatchEvent(new MouseEvent('mouseover', move))
      expect(document.querySelector('.orden-note-preview')).toBeNull()
    } finally {
      window.dispatchEvent(new KeyboardEvent('keyup', {}))
      vi.useRealTimers()
    }
  })
})
describe('a cell follows the note around it', () => {
  test('a name written below becomes a link', async () => {
    const { cell, view } = drawn('[docs][d]')
    expect(cell.querySelector('a')).toBeNull()
    view.dispatch({ changes: { from: view.state.doc.length, insert: '\n[d]: https://d.test\n' } })
    forceParsing(view, view.state.doc.length)
    await vi.waitFor(() => expect(cell.querySelector('a')?.dataset.href).toBe('https://d.test'))
  })
  test('markup is drawn once the note is trusted', () => {
    const { cell, view } = drawn('<kbd>K</kbd>')
    expect(cell.textContent).toBe('<kbd>K</kbd>')
    view.dispatch({ effects: trustedMarkupEffect(true) })
    expect(cell.querySelector('kbd')?.textContent).toBe('K')
  })
  test('typing in a field drawn in a cell leaves the note as it is', () => {
    const cell = tableCell('a <input value="x"> b', { trustedMarkup: true })
    const view = editorOf(cell)
    const before = view.state.doc.toString()
    const field = cell.querySelector('input')
    for (const type of ['beforeinput', 'input', 'compositionend'])
      field?.dispatchEvent(new InputEvent(type, { bubbles: true }))
    expect(view.state.doc.toString()).toBe(before)
  })
})
test('a header keeps its handle to size the column after it was edited', () => {
  const head = tableCell('x').closest('table')?.querySelector<HTMLElement>('th')
  if (!head) throw new Error('no header')
  head.tabIndex = 0
  head.focus()
  expect(head.textContent).toBe('name')
  head.blur()
  return vi.waitFor(() => expect(head.querySelector('.orden-table-resize')).not.toBeNull())
})
describe('a press in a drawn cell lands where it was made', () => {
  test.each([
    ['a %%gone%% bold', 'a  bo', 'a %%gone%% bo'],
    ['see [[Plan of a\\|alias]] end', 'see ali', 'see [[Plan of a\\|ali'],
    ['`a \\| b` end', 'a | b e', '`a \\| b` e'],
    ['AT&amp;T end', 'AT&T e', 'AT&amp;T e'],
    ['\\*a\\* b', '*a* ', '\\*a\\* '],
    ['**[[Plan]]** and #tag x', 'Plan and #ta', '**[[Plan]]** and #ta'],
    ['a \\| b \\| c', 'a | b |', 'a \\| b \\|'],
  ])('%j', (source, shown, wanted) => {
    const cell = tableCell(source)
    expect(cell.textContent.startsWith(shown)).toBe(true)
    expect(source.slice(0, shownInSource(cell, source, shown.length))).toBe(wanted)
  })
})
