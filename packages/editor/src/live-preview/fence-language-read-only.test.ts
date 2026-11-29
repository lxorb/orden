// @vitest-environment jsdom
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { parsed } from '../../test/parsed'
import { noRects } from '../../test/views'
import { ordenMarkdownExtensions } from '../markdown/extensions'
import { livePreview } from '.'
import { noReveal } from './reveal'

beforeAll(noRects)
const NOTE = 'words\n\n```js\nconst a = 1\n```\n\nafter\n'
let views: EditorView[] = []
afterEach(() => {
  for (const view of views) view.destroy()
  views = []
})
function viewOf(readOnly: boolean) {
  const parent = document.createElement('div')
  document.body.append(parent)
  const view = new EditorView({
    parent,
    state: parsed(
      EditorState.create({
        doc: NOTE,
        selection: EditorSelection.cursor(0),
        extensions: [
          markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }),
          livePreview(),
          ...(readOnly ? [EditorView.editable.of(false), EditorState.readOnly.of(true), noReveal.of(true)] : []),
        ],
      }),
    ),
  })
  views.push(view)
  return view
}
function pressLanguage(view: EditorView): HTMLInputElement | null {
  const label = view.dom.querySelector<HTMLElement>('.orden-fence-language')
  if (!label) throw new Error('no language drawn')
  label.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
  return view.dom.querySelector<HTMLInputElement>('.orden-fence-language-input')
}
describe("a code block's language in a note that may only be read (lxorb/orden-issues#1893)", () => {
  test('opens no field to type in, so no caret lands there', () => {
    const view = viewOf(true)
    expect(pressLanguage(view)).toBeNull()
    expect(document.activeElement?.closest('input, [contenteditable="true"]') ?? null).toBeNull()
    expect(view.state.doc.toString()).toBe(NOTE)
  })
  test('while one that may be written opens the field', () => {
    expect(pressLanguage(viewOf(false))).not.toBeNull()
  })
})
