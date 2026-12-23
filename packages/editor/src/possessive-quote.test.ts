// @vitest-environment jsdom
import { ensureSyntaxTree } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { loadCompletion } from './modes'
import { createEditor } from './editor'

const open: EditorView[] = []
beforeAll(async () => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
  await loadCompletion()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
function typedAfter(doc: string, words: string): string {
  const view = createEditor({ parent: document.body, doc, selection: { anchor: doc.length } })
  open.push(view)
  for (const typed of words) {
    ensureSyntaxTree(view.state, view.state.doc.length, 10_000)
    const { from, to } = view.state.selection.main
    const insert = () =>
      view.state.update({
        changes: { from, to, insert: typed },
        selection: { anchor: from + typed.length },
        userEvent: 'input.type',
      })
    const handlers = view.state.facet(EditorView.inputHandler)
    if (!handlers.some((handler) => handler(view, from, to, typed, insert))) view.dispatch(insert())
  }
  return view.state.doc.toString()
}
test.each(['Met [[John]]', 'Met **John**', 'Met [John](https://x.com)'])(
  'an apostrophe typed after %j adds no closing quote',
  (words) => {
    expect(typedAfter(words, "'s dog")).toBe(`${words}'s dog`)
  },
)
