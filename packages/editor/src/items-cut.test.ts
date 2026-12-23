// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { expect, test } from 'vitest'
import { noteView, press, shown } from '../test/notes'
import { setSourceMode } from './modes'

function cut(view: EditorView): string {
  const kept: Record<string, string> = {}
  const event = new Event('cut', { bubbles: true, cancelable: true })
  const setData = (type: string, value: string) => (kept[type] = value)
  Object.defineProperty(event, 'clipboardData', { value: { setData } })
  view.contentDOM.dispatchEvent(event)
  return kept['text/plain'] ?? ''
}
test.each([
  ['a\n\n- «milk\n- eggs»\n- tea\n\nb', '- milk\n- eggs', 'a\n\n- ‸tea\n\nb'],
  ['a\n\n«- milk\n- eggs»\n- tea\n\nb', '- milk\n- eggs', 'a\n\n- ‸tea\n\nb'],
  ['a\n\n- «milk\n- eggs\n»- tea\n\nb', '- milk\n- eggs\n', 'a\n\n- ‸tea\n\nb'],
  ['a\n\n- «milk\n- eggs\n- »tea\n\nb', '- milk\n- eggs\n', 'a\n\n- ‸tea\n\nb'],
  ['a\n\n- [ ] «milk\n- [x] eggs»\n- [ ] tea\n\nb', '- [ ] milk\n- [x] eggs', 'a\n\n- [ ] ‸tea\n\nb'],
  ['a\n\n1. «milk\n2. eggs»\n3. tea\n\nb', '1. milk\n2. eggs', 'a\n\n‸1. tea\n\nb'],
  ['a\n\n- milk\n  - «eggs\n- tea»\n\nb', '  - eggs\n- tea', 'a\n\n- milk\n‸\nb'],
  ['a\n- «milk\n- eggs»', '- milk\n- eggs', 'a‸'],
  ['a\n\n> - «milk\n> - eggs»\n> - tea\n\nb', '> - milk\n> - eggs', 'a\n\n‸> - tea\n\nb'],
  ['a\n\n# «Title\nsome words»\n\nb', '# Title\nsome words', 'a\n\n‸\nb'],
  ['- m«il»k\n- eggs', 'il', '- m‸k\n- eggs'],
  ['- «milk»\n- eggs', 'milk', '- ‸\n- eggs'],
  ['«one\ntwo»\nthree', 'one\ntwo', '‸\nthree'],
  ['- «milk\n- eg»gs\n- tea', 'milk\n- eg', '- ‸gs\n- tea'],
])('out of %j a cut takes %j, and Backspace and Delete the same', (marked, words, wanted) => {
  const view = noteView(marked)
  expect(cut(view)).toBe(words)
  expect(shown(view.state)).toBe(wanted)
  for (const key of ['Backspace', 'Delete']) {
    const again = noteView(marked)
    press(again, key)
    expect(shown(again.state)).toBe(wanted)
  }
})
test('in source mode, where the markers show, a cut takes what is selected', () => {
  const view = noteView('- «milk\n- eggs»\n- tea')
  setSourceMode(view, true)
  expect(cut(view)).toBe('milk\n- eggs')
  expect(shown(view.state)).toBe('- ‸\n- tea')
})
