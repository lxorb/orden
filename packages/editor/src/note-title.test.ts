// @vitest-environment jsdom
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { press } from '../test/notes'
import { focusTitle, intoText, noteTitle, type TitleMount } from './note-title'

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
const open: EditorView[] = []
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
function made(doc: string, mount?: TitleMount): EditorView {
  const parent = document.createElement('div')
  document.body.append(parent)
  const view = new EditorView({
    state: EditorState.create({ doc, extensions: mount ? [noteTitle(mount)] : [] }),
    parent,
  })
  open.push(view)
  return view
}
const titled =
  (editable: boolean): TitleMount =>
  (host) => {
    host.innerHTML = editable
      ? '<div data-title contenteditable="plaintext-only">Plan</div>'
      : '<div data-title role="heading">Plan</div>'
    return () => undefined
  }
describe('the title drawn above a note', () => {
  test('is drawn once, first, kept while the words change, and let go with the editor', () => {
    let mounted = 0
    let gone = 0
    const view = made('Words', (host) => {
      mounted += 1
      host.textContent = 'Plan'
      return () => (gone += 1)
    })
    const heads = view.contentDOM.querySelectorAll('.orden-note-head')
    expect(heads).toHaveLength(1)
    expect(view.contentDOM.firstElementChild?.classList.contains('orden-note-head')).toBe(true)
    view.dispatch({ changes: { from: 0, insert: 'More ' } })
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: '' } })
    expect(mounted).toBe(1)
    expect(view.state.doc.toString()).toBe('')
    open.splice(0).forEach((one) => one.destroy())
    expect(gone).toBe(1)
  })
  test('is not drawn for an editor not given one, and is never part of the words', () => {
    expect(made('Words').contentDOM.querySelector('.orden-note-head')).toBeNull()
    expect(made('Words', titled(true)).state.doc.toString()).toBe('Words')
  })
  test('takes the caret, and gives it back under the front matter', () => {
    const view = made('---\na: 1\n---\nWords', titled(true))
    expect(focusTitle(view)).toBe(true)
    expect(document.activeElement?.hasAttribute('data-title')).toBe(true)
    intoText(view)
    expect(view.state.selection.main.head).toBe('---\na: 1\n---\n'.length)
  })
  test('that cannot be edited does not take the caret', () => {
    expect(focusTitle(made('Words', titled(false)))).toBe(false)
  })
  test('draws no empty line from the gaps in its markup, and a press on its empty part writes on the first line (lxorb/orden-issues#1880)', () => {
    const view = made('Words', (host) => {
      host.innerHTML =
        '<div class="head">\n  <button>Add icon</button>\n  <div data-title contenteditable="plaintext-only">Plan</div>\n</div>'
      return () => undefined
    })
    view.dispatch({ selection: { anchor: 3 } })
    const host = view.contentDOM.querySelector<HTMLElement>('.orden-note-head')!
    expect(getComputedStyle(host).whiteSpace).toBe('normal')
    const press = (on: Element) => {
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      on.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(press(host.querySelector('[data-title]')!)).toBe(false)
    expect(press(host.querySelector('button')!)).toBe(false)
    expect(view.state.selection.main.head).toBe(3)
    expect(press(host.querySelector('.head')!)).toBe(true)
    expect(view.state.selection.main.head).toBe(0)
  })
  test('keeps a caret at the very start under the head, never drawn above it (lxorb/orden-issues#1880)', () => {
    const view = made('Words', titled(true))
    view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(0, -1)]) })
    expect(view.state.selection.main.assoc).toBe(1)
    view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(5, -1)]) })
    expect(view.state.selection.main.assoc).toBe(-1)
    const plain = made('Words')
    plain.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(0, -1)]) })
    expect(plain.state.selection.main.assoc).toBe(-1)
  })
  test.each([
    ['PageUp', {}, 0, 0],
    ['PageUp', { shiftKey: true }, 0, 0],
    ['Home', { ctrlKey: true }, 0, 0],
    ['Home', { ctrlKey: true }, 14, 0],
  ])('is whole in sight after %s %o on the first line', (key, held, at, wanted) => {
    const view = made('Words\n\nand more', titled(true))
    view.dispatch({ selection: { anchor: at } })
    view.scrollDOM.scrollTop = 46
    press(view, key, held)
    expect(view.state.selection.main.head).toBe(wanted)
    expect(view.scrollDOM.scrollTop).toBe(0)
  })
})
