// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { describe, expect, test } from 'vitest'
import { tableCell } from '../../test/cells'
import { insertLink, toggleWrap } from '../commands'
import { selectIn } from './caret'
import { inlineShortcut, runInCell } from './shortcuts'

test.each([
  ['*', 4, 7, '| one *two* | plain |', true],
  ['*', 4, 4, '| one two | plain |', false],
  ['x', 4, 7, '| one two | plain |', false],
])('%s typed over words of a cell from %i to %i', (data, from, to, row, taken) => {
  const cell = tableCell('one two')
  const view = EditorView.findFromDOM(cell.closest<HTMLElement>('.cm-editor')!)!
  cell.focus()
  selectIn(cell, from, to)
  const event = new InputEvent('beforeinput', { inputType: 'insertText', data, bubbles: true, cancelable: true })
  cell.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(taken)
  expect(view.state.doc.toString()).toContain(row)
})

describe('inline commands in a cell', () => {
  test('wrap a selection the way the editor does', () => {
    expect(runInCell(toggleWrap('**'), 'a word b', 2, 6)).toEqual({
      text: 'a **word** b',
      from: 4,
      to: 8,
    })
  })
  test('unwrap what is already wrapped', () => {
    expect(runInCell(toggleWrap('**'), 'a **word** b', 4, 8)).toEqual({
      text: 'a word b',
      from: 2,
      to: 6,
    })
  })
  test('link on Ctrl+K only with words chosen', () => {
    const k = { key: 'k', ctrlKey: true } as KeyboardEvent
    expect(inlineShortcut(k, true)).toBe(insertLink)
    expect(inlineShortcut(k, false)).toBeNull()
  })
  test('leave the caret where the editor would', () => {
    expect(runInCell(insertLink, 'see here', 4, 8)).toEqual({
      text: 'see [here]()',
      from: 11,
      to: 11,
    })
  })
})
