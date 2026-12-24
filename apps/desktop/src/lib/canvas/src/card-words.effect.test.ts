import { flushSync, mount, unmount } from 'svelte'
import { EditorView } from '@orden/editor'
import { expect, test } from 'vitest'
import { emptyCanvas, writeCanvas } from '@orden/markdown/canvas'
import { NoteDoc, Tab } from '../../documents/src/api'
import { withText } from '../../plane/src/api'
import { CanvasStore } from './api'
import CanvasNode from './CanvasNode.svelte'

test('a card changed from outside while an input method composes in it keeps both, and the composition is left alone', async () => {
  const card = { id: 'c', type: 'text', x: 0, y: 0, width: 250, height: 60, text: 'The plan' } as const
  const text = writeCanvas({ ...emptyCanvas(), nodes: [card] })
  const note = new NoteDoc(
    { kind: 'canvas', path: '/space/B.canvas', name: 'B.canvas', text, dirty: false },
    () => undefined,
  )
  const store = new CanvasStore(new Tab(note, 'pane'))
  store.editing = 'c'
  const shown = mount(CanvasNode, {
    target: document.body,
    props: {
      get node() {
        return store.canvas.nodes[0] ?? card
      },
      editing: true,
      canvasPath: '/space/B.canvas',
      trusted: false,
      root: '/space',
      picked: true,
      offset: { x: 0, y: 0 },
      ontext: (now: string) => store.write('c', now),
    },
  })
  flushSync()
  const content = document.querySelector<HTMLElement>('.cm-content')
  const view = content && EditorView.findFromDOM(content)
  if (!view) throw new Error('no editor')
  let composing = true
  Object.defineProperty(view, 'composing', { get: () => composing })
  const type = (insert: string) => {
    view.dispatch({ changes: { from: view.state.doc.length, insert }, userEvent: 'input.type.compose' })
    flushSync()
  }
  type(' k')
  store.edit((canvas) => withText(canvas, 'c', 'Now The plan k'))
  flushSync()
  expect(view.state.doc.toString()).toBe('The plan k')
  type('a')
  composing = false
  content.dispatchEvent(new Event('compositionend', { bubbles: true }))
  await expect.poll(() => view.state.doc.toString()).toBe('Now The plan ka')
  expect(store.canvas.nodes[0]).toMatchObject({ text: 'Now The plan ka' })
  void unmount(shown)
})
