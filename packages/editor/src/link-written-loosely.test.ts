// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import '@orden/markdown/eager'
import { tableCell } from '../test/cells'
import { parsed } from '../test/parsed'
import { noRects } from '../test/views'
import { insertLink } from './commands'
import { loadCompletion } from './completion'
import { editorState } from './editor'
import { linkedPaste } from './paste-link'

const open: EditorView[] = []
beforeAll(async () => {
  noRects()
  await loadCompletion()
})
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
function editor(doc: string, openLink: (href: string) => void = () => undefined, anchor = doc.length) {
  const view = new EditorView({
    state: parsed(editorState({ doc, selection: { anchor }, openLink })),
    parent: document.body,
  })
  open.push(view)
  return view
}
function typed(view: EditorView, words: string): string {
  for (const character of words) {
    const { from, to } = view.state.selection.main
    const insert = () =>
      view.state.update({ changes: { from, to, insert: character }, selection: { anchor: from + 1 } })
    if (view.state.facet(EditorView.inputHandler).some((one) => one(view, from, to, character, insert))) continue
    view.dispatch(insert())
  }
  return view.state.doc.toString()
}
const ADDRESSES = [
  'https://wikipedia.com/',
  'wikipedia.com',
  'https:wikipedia.com',
  'https:/x',
  'https:://x',
  '//x',
  'mailto:a@b.dev',
  'https://例子.com',
  './Other.md',
  'localhost:3000',
]
describe('an address in a link', () => {
  test.each(ADDRESSES)('typed as %j is kept as typed', (address) => {
    const view = editor('')
    insertLink(view)
    expect(typed(view, address)).toBe(`[](${address})`)
  })
  test('pasted over words is kept as pasted', () => {
    const { state } = editor('words')
    const picked = state.update({ selection: { anchor: 0, head: 5 } }).state
    const spec = linkedPaste(picked, 'https://wikipedia.com/')
    expect(spec && picked.update(spec).state.doc.toString()).toBe('[words](https://wikipedia.com/)')
    expect(linkedPaste(picked, 'https:://wikipedia.com/')).toBeNull()
  })
})
const PRESSES = [
  ['Ctrl+click', { button: 0, ctrlKey: true, metaKey: true }],
  ['a middle click', { button: 1 }],
] as const
describe.each(PRESSES)('%s', (_, press) => {
  const pressed = (target: Element | null) =>
    target?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, ...press }))
  test.each(['https:://wikipedia.com/', '//x.dev', 'tel:+41441234567'])(
    'on a link to %j asks for the same in a note and in a table',
    (address) => {
      const asked: string[] = []
      const openLink = (href: string) => void asked.push(href)
      pressed(editor(`[x](${address})\n\nend`, openLink).contentDOM.querySelector('.orden-link'))
      pressed(tableCell(`[x](${address})`, { openLink }).querySelector('a'))
      expect(asked).toEqual([address, address])
    },
  )
  test.each(['file:///etc/passwd', 'javascript:alert(1)', 'localhost:3000', 'orden://open?path=x'])(
    'on a link to %j hands it to the app to refuse, and opens nothing without one',
    (address) => {
      const asked: string[] = []
      const link = (view: EditorView) => view.contentDOM.querySelector('.orden-link')
      pressed(link(editor(`[x](${address})\n\nend`, (href) => void asked.push(href))))
      expect(asked).toEqual([address])
      const opened: unknown[] = []
      const windows = vi.spyOn(window, 'open').mockImplementation((url) => {
        opened.push(url)
        return null
      })
      const doc = `[x](${address})\n\nend`
      const bare = new EditorView({
        state: parsed(editorState({ doc, selection: { anchor: doc.length } })),
        parent: document.body,
      })
      open.push(bare)
      pressed(link(bare))
      windows.mockRestore()
      expect(opened).toEqual([])
    },
  )
})
