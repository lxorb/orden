// @vitest-environment jsdom
import { EditorSelection, type EditorState, type SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { barsEscaped } from '@orden/markdown/table-row'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import { tableCell } from '../../test/cells'
import { editorState } from '../editor'
import { editorBindings, keylessCommands } from '../keymap'
import { loadLineCommands } from '../line-door'
import type { KeyOverrides } from '../shortcuts'
import { asks, insideCell } from '../writing'
import { selectIn } from './caret'

beforeAll(loadLineCommands)
function drawn(source: string, from: number, to: number, shortcuts: KeyOverrides = {}) {
  const cell = tableCell(source, { shortcuts })
  const view = EditorView.findFromDOM(cell.closest<HTMLElement>('.cm-editor')!)!
  cell.focus()
  selectIn(cell, from, to)
  return { cell, row: () => view.state.doc.line(5).text }
}
function tdNow(): HTMLElement {
  const { activeElement } = document
  if (!(activeElement instanceof HTMLTableCellElement)) throw new Error('no cell has the focus')
  return activeElement
}
const KEYS: Record<string, [key: string, keyCode: number]> = {
  5: ['%', 53],
  '`': ['~', 192],
}
function press(cell: HTMLElement, chord: string): boolean {
  const held = chord.split('-')
  const last = held.pop() ?? ''
  const shiftKey = held.includes('Shift')
  const [key, keyCode] = KEYS[last] ?? [shiftKey ? last.toUpperCase() : last, last.toUpperCase().charCodeAt(0)]
  const holds = { ctrlKey: held.includes('Ctrl'), altKey: held.includes('Alt'), shiftKey }
  return !cell.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, ...holds, bubbles: true, cancelable: true }))
}
test.each([
  ['*', 4, 7, '| one *two* | plain |', true],
  ['*', 4, 4, '| one two | plain |', false],
  ['x', 4, 7, '| one two | plain |', false],
])('%s typed over words of a cell from %i to %i', (data, from, to, wanted, taken) => {
  const { cell, row } = drawn('one two', from, to)
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true })
  cell.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(taken)
  expect(row()).toBe(wanted)
})
describe('a shortcut in a cell', () => {
  test.each([
    ['Ctrl-b', 'one **two**'],
    ['Ctrl-i', 'one *two*'],
    ['Ctrl-u', 'one <u>two</u>'],
    ['Ctrl-Shift-`', 'one `two`'],
    ['Alt-Shift-5', 'one ~~two~~'],
    ['Ctrl-Shift-h', 'one ==two=='],
    ['Ctrl-k', 'one [two]()'],
  ])('%s writes %s', (chord, wanted) => {
    const { cell, row } = drawn('one two', 4, 7)
    expect(press(cell, chord)).toBe(true)
    expect(row()).toBe(`| ${wanted} | plain |`)
  })
  test('answers to the key chosen in the settings, and the old key to nothing', () => {
    const { cell, row } = drawn('one two', 4, 7, { 'format.bold': 'Mod-j', 'format.italic': null })
    expect([press(cell, 'Ctrl-b'), press(cell, 'Ctrl-i')]).toEqual([false, false])
    expect(row()).toBe('| one two | plain |')
    expect(press(cell, 'Ctrl-j')).toBe(true)
    expect(row()).toBe('| one **two** | plain |')
  })
  test('takes back and does again on the keys chosen for that', async () => {
    const { cell, row } = drawn('one two', 4, 7, { 'edit.undo': 'Mod-e', 'edit.redo': 'Mod-Shift-e' })
    const focused = () => vi.waitFor(() => tdNow())
    press(cell, 'Ctrl-b')
    press(await focused(), 'Ctrl-e')
    expect(row()).toBe('| one two | plain |')
    press(await focused(), 'Ctrl-Shift-e')
    expect(row()).toBe('| one **two** | plain |')
  })
  test('selects all of the cell on the key chosen for that', () => {
    const { cell } = drawn('one two', 4, 4, { 'edit.select-all': 'Mod-e' })
    expect(press(cell, 'Ctrl-e')).toBe(true)
    expect(getSelection()?.toString()).toBe('one two')
  })
  test('lets Ctrl+K go by without words chosen, unless Link was put there', () => {
    const plain = drawn('one two', 4, 4)
    expect(press(plain.cell, 'Ctrl-k')).toBe(false)
    expect(plain.row()).toBe('| one two | plain |')
    const chosen = drawn('one two', 4, 4, { 'format.link': 'Mod-k' })
    expect(press(chosen.cell, 'Ctrl-k')).toBe(true)
    expect(chosen.row()).toBe('| one []()two | plain |')
  })
  test('keeps the bar of a cell escaped, inside the mark, beside it and marked alone', () => {
    const inside = drawn('a\\|b', 0, 4)
    press(inside.cell, 'Ctrl-b')
    expect(inside.row()).toBe('| **a\\|b** | plain |')
    const beside = drawn('a\\|b', 3, 4)
    press(beside.cell, 'Ctrl-b')
    expect(beside.row()).toBe('| a\\|**b** | plain |')
    const alone = drawn('a\\|b', 2, 3)
    press(alone.cell, 'Ctrl-b')
    expect(alone.row()).toBe('| a\\**\\|**b | plain |')
  })
  test('that would need a line of its own writes nothing', () => {
    const { cell, row } = drawn('one two', 4, 7)
    expect(['Ctrl-1', 'Ctrl-Shift-q', 'Ctrl-j'].map((chord) => press(cell, chord))).toEqual([false, false, false])
    expect(row()).toBe('| one two | plain |')
  })
})
describe('every command, on every text of up to three signs, at every place in it', () => {
  const SIGNS = ['a', ' ', '*', '|', '=', '`']
  const texts = ['']
  for (const text of texts) if (text.length < 3) texts.push(...SIGNS.map((sign) => text + sign))
  const ABOVE = '| h | i |\n| - | - |\n| '
  const select = (state: EditorState, from: number, to: number) =>
    state.update({ selection: EditorSelection.range(from, to), filter: false }).state
  const span = ({ from, to }: SelectionRange, base: number, end: number) =>
    from < base || to > end ? null : { from: from - base, to: to - base }
  const commands = [...editorBindings, ...keylessCommands].flatMap((spec) =>
    spec.on === 'text' || spec.on === 'selection' ? [spec] : [],
  )
  const INLINE = [
    'edit.expand-selection',
    'edit.select-word',
    'edit.title-case',
    'edit.upper-case',
    'format.bold',
    'format.clear',
    'format.code',
    'format.comment',
    'format.highlight',
    'format.image',
    'format.inline-math',
    'format.italic',
    'format.link',
    'format.strikethrough',
    'format.subscript',
    'format.superscript',
    'format.underline',
    'paragraph.footnote',
  ]
  test('writes in a cell what it writes in a note, or nothing at all', () => {
    const answered = new Set<string>()
    const differ = new Set<string>()
    for (const middle of texts) {
      const text = `x ${middle} x`
      const inCell = barsEscaped(text)
      const placed = (whole: string, offset: number) => barsEscaped(whole.slice(0, offset)).length
      const note = editorState({ doc: `${text}\n\nend` })
      const table = editorState({ doc: `${ABOVE}${inCell} | y |\n\nend` })
      const base = ABOVE.length
      for (let from = 2; from <= 2 + middle.length; from++)
        for (let to = from; to <= 2 + middle.length; to++) {
          const alone = select(note, from, to)
          const cell = select(table, base + placed(text, from), base + placed(text, to))
          for (const { id, run } of commands) {
            const spec = asks(cell, run).spec
            const made = spec && insideCell(cell, spec)
            const plain = asks(alone, run).spec
            const wanted = alone.update(plain ?? {}, { filter: false })
            const line = wanted.newDoc.line(1).text
            if (!made) {
              if (INLINE.includes(id) && line !== text) differ.add(`${id} leaves ${text}`)
              continue
            }
            answered.add(id)
            const row = made.newDoc.line(3)
            const got = row.text.slice(2, -' | y |'.length)
            const held = span(made.newSelection.main, base, base + got.length)
            const chosen = span(wanted.newSelection.main, 0, line.length)
            const at = chosen && { from: placed(line, chosen.from), to: placed(line, chosen.to) }
            if (got !== barsEscaped(line)) differ.add(`${id} on ${text}: ${got}`)
            else if (id !== 'edit.expand-selection' && JSON.stringify(held) !== JSON.stringify(at))
              differ.add(`${id} on ${text} selects ${JSON.stringify(held)}`)
          }
        }
    }
    expect([...differ]).toEqual([])
    expect([...answered].sort()).toEqual(INLINE)
  })
})
