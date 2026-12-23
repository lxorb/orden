// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { noteView } from '../../test/notes'
import { keptViews } from '../../test/views'
import { createEditor } from '../editor'
import { SharedDoc } from '../shared'

const open = keptViews()
const thrown: unknown[] = []
const heard = (event: ErrorEvent) => thrown.push(event.error)
beforeEach(() => window.addEventListener('error', heard))
afterEach(() => {
  window.removeEventListener('error', heard)
  expect(thrown.splice(0)).toEqual([])
})
const NOTE = 'words that run on and on\n\n```js\nconst a = 1\n```\n'
function asked(view: EditorView): HTMLInputElement | null {
  const label = view.dom.querySelector('.orden-fence-language')
  expect(label).not.toBeNull()
  label?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  return view.dom.querySelector<HTMLInputElement>('.orden-fence-language-input')
}
function typed(view: EditorView, language: string): HTMLInputElement {
  const field = asked(view)
  if (!field) throw new Error('no field to type the language in')
  field.value = language
  return field
}
async function left(field: HTMLInputElement) {
  field.blur()
  await Promise.resolve()
  await Promise.resolve()
}
test.each([
  ['```js\na\n```\n', 'python', '```python\na\n```\n'],
  ['```js\na\n```\n', 'py`thon', '```python\na\n```\n'],
  ['~~~js\na\n~~~\n', 'py`', '~~~py`\na\n~~~\n'],
  ['```\na\n```\n', 'python', '```python\na\n```\n'],
])('in %j, %j is the language once its field is left', async (note, language, wanted) => {
  const view = noteView(note)
  await left(typed(view, language))
  expect(view.state.doc.toString()).toBe(wanted)
})
test('a note that may only be read opens no field, so no caret lands there', () => {
  expect(asked(noteView(NOTE, { readOnly: true }))).toBeNull()
  expect(document.activeElement?.closest('input, [contenteditable="true"]') ?? null).toBeNull()
})
test('the language is not written over a fence that changed meanwhile', async () => {
  const view = noteView(NOTE)
  const field = typed(view, 'python')
  const from = NOTE.indexOf('js')
  view.dispatch({ changes: { from, to: from + 2, insert: 'ts' } })
  await left(field)
  expect(view.state.doc.toString()).toBe(NOTE.replace('js', 'ts'))
})
test.each(['```\nmore\n```\n', 'hi'])('a pane that moved to %j meanwhile writes it into its own note', async (text) => {
  const view = noteView(NOTE)
  const [mine, other] = [new SharedDoc(NOTE), new SharedDoc(text)]
  mine.join(view)
  const field = typed(view, 'python')
  other.join(view)
  field.closest('.cm-line')?.remove()
  await left(field)
  view.destroy()
  await Promise.resolve()
  expect([mine.text.toString(), other.text.toString()]).toEqual([NOTE.replace('js', 'python'), text])
})
test('a header drawn anew while its field is typed in keeps what was typed', async () => {
  const shared = new SharedDoc('Above\n\n```js a.js\na\n```\n')
  const view = createEditor({ parent: document.body, shared, selection: { anchor: 0 } })
  open.push(view)
  typed(view, 'python')
  view.dispatch({ changes: { from: view.state.doc.line(3).to, insert: 'on' } })
  await Promise.resolve()
  await Promise.resolve()
  expect(view.state.doc.toString()).toBe('Above\n\n```python a.json\na\n```\n')
})
