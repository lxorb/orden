import { expect, test } from 'vitest'
import { readsLongLines } from '../../../scripts/growth'
import { renderMarkdown } from './index'

const rows = (source: string): string[] =>
  renderMarkdown(source, { rows: true, escapeHtml: true })
    .replace(/<br>/g, '<p></p>')
    .replace(/<span class="orden-bullet" data-depth="(\d)"><\/span>/g, '•$1')
    .split(/<\/p>\n?/)
    .slice(0, -1)
    .map((row) => row.replace(/<[^>]*>/g, ''))
test.each([
  ['one\n\n\ntwo', ['one', '', '', 'two']],
  ['one  \n   two \n', ['one  ', '   two ', '']],
  ['\none', ['', 'one']],
  ['before\n- a\n\n- b\n  - c\n    more\n\nafter', ['before', '•0 a', '', '•0 b', '  •1 c', '    more', '', 'after']],
  ['- a\n\n  words\n1. one\n7. two\n', ['•0 a', '', '  words', '1. one', '7. two', '']],
  ['- [ ] open\n- [x] done\n- \n- end', ['open', 'done', '•0 ', '•0 end']],
  ['> a\n>\n> - b\n\nafter', ['a', '', '•0 b', '', 'after']],
  ['**a\nb** c\n d', ['a', 'b c', ' d']],
])('a text on a plane has a row for every line of its source: %j', (source, wanted) => {
  expect(rows(source).map((row) => row.replace(/^\n/, ''))).toEqual(wanted)
})
test('the cost of its rows grows with its length', () => {
  readsLongLines((text) => renderMarkdown(text, { rows: true }))
}, 60_000)
