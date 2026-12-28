// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { parseWikilink } from '@orden/markdown/links'
import { afterEach, describe, expect, test } from 'vitest'
import { WebEmbedWidget } from '../src/live-preview/web'
import type { LinkSpan } from '../src/wikilink/at'
import { embedWidget } from '../src/wikilink/embed'
import { type PlacedIndex, noteIndex } from '../src/wikilink/notes'

const SPACE: PlacedIndex = {
  notes: [{ path: 'Other.md', name: 'Other', headings: [], blocks: [], aliases: [] }],
  files: [],
  path: 'Here.md',
  source: () => 'names',
  read: () => Promise.resolve('Other words.'),
  render: (source) => Promise.resolve(source),
}
const open: EditorView[] = []
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
function viewOf(): EditorView {
  const view = new EditorView({
    state: EditorState.create({ extensions: [noteIndex.of(SPACE)] }),
  })
  open.push(view)
  return view
}
function link(inner: string): LinkSpan {
  const parsed = parseWikilink(inner, true)
  if (!parsed) throw new Error(`${inner} is not a link`)
  return { ...parsed, kind: 'wikilink', from: 0, to: 0 }
}
describe('blocks drawn in the text', () => {
  test('keep a box with a margin of its own inside a room without one', () => {
    const view = viewOf()
    for (const drawn of [
      embedWidget(view.state, link('Other')).toDOM(view),
      embedWidget(view.state, link('Plan.pdf')).toDOM(view),
      new WebEmbedWidget('<div class="embed-web"></div>').toDOM(),
    ]) {
      expect(drawn.className).toBe('orden-block-room')
      expect(drawn.firstElementChild).not.toBeNull()
    }
  })
})
