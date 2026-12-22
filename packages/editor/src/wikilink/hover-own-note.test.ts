// @vitest-environment jsdom
import { activateHover, EditorView } from '@codemirror/view'
import { beforeAll, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { createEditor } from '../editor'
import { SharedDoc } from '../shared'
import type { PreviewMount } from './hover'
import type { NoteIndex } from './notes'

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
const NOTE = 'See [[#Part]] now.\n\n# Part\n\nend\n'
test('a card over a link to the note it stands in stays while it is typed in, and goes once the note is', async () => {
  const live = new SharedDoc(NOTE)
  const notes: NoteIndex = { notes: [], files: [], path: 'Today.md', read: () => Promise.resolve(NOTE) }
  let inner: EditorView | null = null
  const editPreview: PreviewMount = (parent) => {
    const card = createEditor({ parent, shared: live })
    inner = card
    return Promise.resolve(() => card.destroy())
  }
  const view = createEditor({
    parent: document.body,
    shared: live,
    selection: { anchor: NOTE.length },
    notes,
    editPreview,
  })
  window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, metaKey: true }))
  activateHover(view, NOTE.indexOf('Part'), 1)
  const card = await vi.waitFor(() => {
    if (!inner) throw new Error('no card')
    return inner
  })
  card.dom.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  for (const key of ['a', 'b']) card.dispatch({ changes: { from: live.text.length, insert: key } })
  expect(view.state.doc.toString()).toBe(`${NOTE}ab`)
  expect(card.dom.isConnected).toBe(true)
  view.dispatch({ changes: { from: 0, insert: 'x' } })
  expect(card.dom.isConnected).toBe(false)
  view.destroy()
  window.dispatchEvent(new KeyboardEvent('keyup', {}))
})
test('a card that went while its note was still being read lets the note go', async () => {
  let read: (release: () => void) => void = () => undefined
  const editPreview = vi.fn<PreviewMount>(() => new Promise((done) => (read = done)))
  const notes: NoteIndex = { notes: [], files: [], path: 'Today.md', read: () => Promise.resolve(NOTE) }
  const view = createEditor({ parent: document.body, doc: NOTE, notes, editPreview })
  window.dispatchEvent(new KeyboardEvent('keydown', { ctrlKey: true, metaKey: true }))
  activateHover(view, NOTE.indexOf('Part'), 1)
  await vi.waitFor(() => expect(editPreview).toHaveBeenCalledOnce())
  view.dispatch({ changes: { from: 0, insert: 'x' } })
  expect(document.querySelector('.orden-note-preview')).toBeNull()
  const release = vi.fn()
  read(release)
  await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
  view.destroy()
  window.dispatchEvent(new KeyboardEvent('keyup', {}))
})
