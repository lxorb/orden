// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { expect, test } from 'vitest'
import '@orden/markdown/eager'
import { noteView, typed } from '../test/notes'
import { landOnLine } from './landing'
import { setModes } from './modes'

const WAYS: [string, (view: EditorView) => void][] = [
  ['the outline or the palette', (view) => landOnLine(view, 4)],
  [
    'the table of contents',
    (view) =>
      view.dom
        .querySelector('.orden-toc a')
        ?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })),
  ],
]
test.each(WAYS)('landing on a heading from %s puts the caret after its hidden hashes', (_, land) => {
  const view = noteView('[toc]\n\nintro‸\n\n## Plan\n\nwords')
  setModes(view, { quietMarks: true })
  land(view)
  typed(view, 'x')
  expect(view.state.doc.line(5).text).toBe('## xPlan')
})
