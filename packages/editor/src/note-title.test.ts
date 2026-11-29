// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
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
})
