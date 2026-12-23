// @vitest-environment jsdom
import '@orden/markdown/eager'
import { expect, test } from 'vitest'
import { noteView } from '../test/notes'
import { setRightToLeft } from './modes'

test.each([
  [
    '# Title\n\nمرحبا بالعالم\n\n- عنصر\n\nplain\n\n42',
    false,
    [null, null, 'rtl', null, 'rtl', null, null, null, null],
  ],
  ['مرحبا\n\nhello\n\n42', true, [null, null, 'ltr', null, null]],
  ['- **مرحبا** world\n# 12 שלום\n> [!note] hello مرحبا', false, ['rtl', 'rtl', 'ltr']],
  ['- [ ] שלום עולם\n- [x] שלום עולם\n- [X] مرحبا', false, ['rtl', 'rtl', 'rtl']],
  ['- [ ] مرحبا\n- [x] مرحبا', true, [null, null]],
  ['> [!note] כותרת\n> גוף', false, ['rtl', 'rtl']],
  ['---\nعنوان: x\n---\n\n```\nمرحبا\n```', false, [null, null, null, null, null, null, null]],
])('each line of %j reads the way of its first strong letter, in a note right to left: %s', (note, rtl, wanted) => {
  const view = noteView(`${note}\n\n42‸`)
  setRightToLeft(view, rtl)
  const lines = [...view.contentDOM.querySelectorAll('.cm-line')].slice(0, wanted.length)
  expect(lines.map((line) => line.getAttribute('dir'))).toEqual(wanted)
})
