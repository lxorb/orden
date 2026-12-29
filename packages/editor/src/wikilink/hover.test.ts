// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { activateHover, type EditorView } from '@codemirror/view'
import { providePort } from '@orden/contracts'
import '@orden/markdown/eager'
import { sectionOf } from '@orden/markdown/sections'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { noteView } from '../../test/notes'
import { createEditor } from '../editor'
import { SharedDoc } from '../shared'
import { type PreviewMount, previewNoteOf } from './hover'
import type { PlacedIndex } from './notes'

const WEEK = `# Week\r\n\r\n${'- day\r\n'.repeat(30)}\r\n## Plans\r\n\r\nCall the bank. ^id\r\n`
const block = { heading: null, block: 'id' }
describe('the note a card opens', () => {
  test.each([
    ['## Monday\n\n- [ ] call mum\n\n## Tuesday\n\n- [ ] call mum ^id\n', block, '- [ ] call mum ^id'],
    ['## Monday\n\nThe milk.\n\n## Tuesday\n\nThe milk. ^id\n', block, 'The milk. ^id'],
    ['# Code\n\n```js\nfirst()\n```\n\n```js\nsecond()\n```\n\n^id\n', block, '```js\nsecond'],
    ['| Day |\n| - |\n| Mon |\n\n## Two\n\n| Day |\n| - |\n| Tue |\n\n^id\n', block, '| Day |\n| - |\n| Tue'],
    ['# Plan\n\n## Tasks for Monday\n\n## Tasks\n\nWrite.\n', { heading: 'Tasks', block: null }, '## Tasks\n'],
    [WEEK, block, 'Call the bank'],
    [WEEK, { heading: 'Plans', block: null }, '## Plans'],
  ])('in %j, for %j, stands at %j', (source, link, wanted) => {
    const state = EditorState.create()
    const { at, text, readOnly } = previewNoteOf(state, 'Week.md', source, sectionOf(source, link)!, link)
    expect({ at, text, readOnly }).toEqual({
      at: state.toText(source).toString().indexOf(wanted),
      text: source,
      readOnly: false,
    })
  })
  test('may not be written where the note it opened over may not', () => {
    const state = EditorState.create({ extensions: EditorState.readOnly.of(true) })
    expect(previewNoteOf(state, 'Week.md', WEEK, WEEK).readOnly).toBe(true)
  })
})
describe('the card over a link', () => {
  const held = (type: string, down: boolean) =>
    window.dispatchEvent(new KeyboardEvent(type, { ctrlKey: down, metaKey: down }))
  afterEach(() => void held('keyup', false))
  const NOTE = 'See [[#Part]] now.\n\n# Part\n\n| site |\n| - |\n| [docs](https://x.test) |\n\nend\n'
  const hover = (view: EditorView) => {
    held('keydown', true)
    activateHover(view, NOTE.indexOf('Part'), 1)
  }
  const notes: PlacedIndex = {
    notes: [],
    files: [],
    path: 'Today.md',
    source: () => 'names',
    read: () => Promise.resolve(NOTE),
  }
  test('stays while it is typed in, and goes once the note under it is', async () => {
    const shared = new SharedDoc(NOTE)
    let inner: EditorView | null = null
    const editPreview: PreviewMount = (parent) => {
      const card = createEditor({ parent, shared })
      inner = card
      return Promise.resolve(() => card.destroy())
    }
    const view = createEditor({ parent: document.body, shared, notes, editPreview })
    hover(view)
    const card = await vi.waitFor(() => {
      if (!inner) throw new Error('no card')
      return inner
    })
    card.dom.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    for (const key of ['a', 'b']) card.dispatch({ changes: { from: shared.text.length, insert: key } })
    expect(view.state.doc.toString()).toBe(`${NOTE}ab`)
    expect(card.dom.isConnected).toBe(true)
    view.dispatch({ changes: { from: 0, insert: 'x' } })
    expect(card.dom.isConnected).toBe(false)
    view.destroy()
  })
  test('is told to the window, which closes it with the note it shows', async () => {
    let close: () => void = () => undefined
    const gone = vi.fn()
    const unprovided = providePort('shell.card', (_, shut) => {
      close = shut
      return gone
    })
    const view = noteView(NOTE, { notes })
    hover(view)
    await vi.waitFor(() => expect(document.querySelector('.orden-note-preview')?.textContent).toContain('docs'))
    close()
    expect(document.querySelector('.orden-note-preview')).toBeNull()
    expect(gone).toHaveBeenCalledOnce()
    unprovided()
  })
  test('lets a note go that was still being read when it went', async () => {
    let read: (release: () => void) => void = () => undefined
    const editPreview = vi.fn<PreviewMount>(() => new Promise((done) => (read = done)))
    const view = noteView(NOTE, { notes, editPreview })
    hover(view)
    await vi.waitFor(() => expect(editPreview).toHaveBeenCalledOnce())
    view.dispatch({ changes: { from: 0, insert: 'x' } })
    expect(document.querySelector('.orden-note-preview')).toBeNull()
    const release = vi.fn()
    read(release)
    await vi.waitFor(() => expect(release).toHaveBeenCalledOnce())
  })
  test.each([{ button: 0, ctrlKey: true, metaKey: true }, { button: 1 }])(
    'opens a link in a table of its note once on %j',
    async (keys) => {
      const links: string[] = []
      const openLink = (href: string) => void links.push(href)
      const editPreview: PreviewMount = (parent, { text }) => {
        const card = createEditor({ parent, doc: text, openLink })
        return Promise.resolve(() => card.destroy())
      }
      const view = noteView(NOTE, { notes, editPreview, openLink })
      hover(view)
      const anchor = await vi.waitFor(() => {
        const found = document.querySelector('.orden-note-preview td a[href]')
        if (!found) throw new Error('no link in the card')
        return found
      })
      for (const type of ['mousedown', 'mouseup', 'click'])
        anchor.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...keys }))
      expect(links).toEqual(['https://x.test'])
    },
  )
})
