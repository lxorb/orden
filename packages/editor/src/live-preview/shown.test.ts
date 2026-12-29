// @vitest-environment jsdom
import type { EditorView } from '@codemirror/view'
import { renderMarkdown } from '@orden/markdown'
import '@orden/markdown/eager'
import { headingsOf } from '@orden/markdown/links'
import { sectionOf } from '@orden/markdown/sections'
import { describe, expect, test } from 'vitest'
import { noteView, typed } from '../../test/notes'
import { setModes } from '../modes'
import { headings } from './toc'

const parked = (note: string) => noteView(`${note}\n\nx‸`)
const lines = (view: EditorView) =>
  [...view.contentDOM.querySelectorAll('.cm-line')].slice(0, -2).map((line) => line.textContent)
const links = (view: EditorView) =>
  [...view.contentDOM.querySelectorAll<HTMLElement>('.orden-link')].map((link) => [
    link.textContent,
    link.dataset.href ?? link.dataset.note,
  ])
describe('Live Preview shows the words the reading view shows', () => {
  test.each([
    ['if a == b and c == d then stop', ['if a == b and c == d then stop']],
    ['a ==b== c', ['a b c']],
    ['<!-- todo --> call the bank', [' call the bank']],
    ['Monday\n<!-- later --> buy milk', ['Monday', ' buy milk']],
    ['as said [sic] and in [1] too', ['as said [sic] and in [1] too']],
    ['he said [*sic*] it', ['he said [sic] it']],
    [
      'Claim[^1].\n\n[^1]: See [the docs](https://x.test) and **this** part.',
      ['Claim1.', '', '1 See the docs and this part.'],
    ],
    ['That is great![^1]\n\n[^1]: The note.', ['That is great!1', '', '1 The note.']],
    ['Term\n: has **bold** words', ['Term', ' has bold words']],
    ['See the docs [https://example.com/docs].', ['See the docs [https://example.com/docs].']],
    ['It takes about ~5 min, or ~10 min by bus.', ['It takes about ~5 min, or ~10 min by bus.']],
    ['Files live in ~/notes and ~/work.', ['Files live in ~/notes and ~/work.']],
    ['2^10 is 1024 and 2^20 is a million.', ['2^10 is 1024 and 2^20 is a million.']],
    ['H~2~O and X^2^', ['H2O and X2']],
  ])('%j', (note, wanted) => {
    expect(lines(parked(note))).toEqual(wanted)
    const page = document.createElement('div')
    page.innerHTML = renderMarkdown(note)
    const words = (text: string) => text.replace(/[\s:↩]/g, '')
    if (!note.includes('[^1]')) expect(words(page.textContent)).toBe(words(wanted.join('')))
  })
  test('code and nested items in a callout keep their own indentation', () => {
    const code = lines(parked('> [!example] Python\n> ```py\n> def total(items):\n>     return sum(items)\n> ```'))
    expect(code.slice(2, 4)).toEqual(['def total(items):', '    return sum(items)'])
    const indents = lines(parked('> [!note]\n> - step\n>   ```py\n>   if ready:\n>       go()\n>   ```')).map(
      (line) => /^ */.exec(line)?.[0].length ?? 0,
    )
    expect((indents[4] ?? 0) - (indents[3] ?? 0)).toBe(4)
  })
})
describe('a link in Live Preview', () => {
  test.each([
    ['see [the **best** docs](https://x.dev) now', 'the best docs', 'https://x.dev'],
    ['run [`npm i`](https://x.dev) first', 'npm i', 'https://x.dev'],
    ['open [*plan*](Plan.md) today', 'plan', 'Plan.md'],
    ['see [the **one**][r] here\n\n[r]: https://x.dev', 'the one', 'https://x.dev'],
    ['[https://example.com](https://example.com)', 'https://example.com', 'https://example.com'],
    ['[Visit www.example.com now](https://example.com)', 'Visit www.example.com now', 'https://example.com'],
    ['write to foo@bar.com today', 'foo@bar.com', 'mailto:foo@bar.com'],
    ['<foo@bar.com>', 'foo@bar.com', 'mailto:foo@bar.com'],
    ['see [docs at https://x.com] now', 'https://x.com', 'https://x.com'],
    ['Claim[^1].\n\n[^1]: See [the docs](https://x.test).', 'the docs', 'https://x.test'],
    ['see https://a.test/?b=\\[1\\] now', 'https://a.test/?b=\\[1\\]', 'https://a.test/?b=[1]'],
    ['see https://a.test/a\\`b now', 'https://a.test/a\\`b', 'https://a.test/a`b'],
    ['(see https://a.test/a_b\\_) now', 'https://a.test/a_b', 'https://a.test/a_b'],
    ['see <https://a.test/\\[1\\]> now', 'https://a.test/\\[1\\]', 'https://a.test/\\[1\\]'],
    ['see www.w.dev now', 'www.w.dev', 'https://www.w.dev'],
    ['see [text][ref] here\n\n[ref]: https://x.com', 'text', 'https://x.com'],
    ['see [ref] here\n\n[ref]: https://x.com', 'ref', 'https://x.com'],
    ['see [below](#heading) now', 'below', '#heading'],
    ['see [get(key[, options])](#get) now', 'get(key[, options])', '#get'],
    ['open http://localhost:8080/x now', 'http://localhost:8080/x', 'http://localhost:8080/x'],
    ['see www.w.dev?a=1#b now', 'www.w.dev?a=1#b', 'https://www.w.dev?a=1#b'],
    ['see [the docs](https://x.dev)[^1] now', 'the docs', 'https://x.dev'],
  ])('%j', (note, words, target) => {
    expect(links(parked(note))).toContainEqual([words, target])
  })
  test('is none for words in brackets, or for the marker of a callout', () => {
    expect(links(parked('He said [sic] it, see [1].\n\n> [!note] Title\n> body'))).toEqual([])
  })
})
describe('a heading beside comments is listed the same in the editor, the reading view and in links', () => {
  test.each([
    ['# Plans %%draft%%\n\nCall the bank\n\n# Later <!-- todo -->\n\nPay', ['Plans', 'Later']],
    ['# Plans\n\n%%\n# Old plan\n\nold words\n%%\n\n# Later\n\nCall the bank', ['Plans', 'Later']],
    ['# Plans\n\n<!--\n# Old plan\n\nold words\n-->\n\n# Later\n\nCall the bank', ['Plans', 'Later']],
    ['Intro. %% draft\n\nSecond draft paragraph.\n\n%%\n\n# Next\n\nCall the bank', ['Next']],
    ['# Plans %%\nold plan\n%%\n\n# Next\n\nCall the bank', ['Plans', 'Next']],
    ['Wrap words in `%%` to hide them.\n%%\nold plan\n%%\n\n# Next\n\nCall the bank', ['Next']],
    ['# Plans\n\nSee the bank %%ask about\nthe fee\n%%\n\n# Later\n\nCall the bank', ['Plans', 'Later']],
    ['---\n# settings for the export\ntitle: x\n---\n# Real', ['Real']],
  ])('%j', (note, wanted) => {
    const view = parked(note)
    expect(headingsOf(note)).toEqual(wanted)
    expect(headings(view.state).map((one) => one.text)).toEqual(wanted)
    expect(view.contentDOM.querySelectorAll('.orden-h1')).toHaveLength(wanted.length)
    expect(renderMarkdown(note).match(/<h1/g)).toHaveLength(wanted.length)
    const last = view.contentDOM.querySelectorAll('.cm-line')[note.split('\n').length - 1]
    if (note.endsWith('bank')) expect(last?.querySelector('.md-meta')).toBeNull()
  })
  test('and its section keeps the comment', () => {
    const note = '# Plans\n<!--\n# Old plan\n-->\nCall the bank\n\n# Next\n'
    expect(sectionOf(note, { heading: 'Plans', block: null })).toContain('Call the bank')
    expect(sectionOf('# Plans %%draft%%\n\nPay\n', { heading: 'Plans', block: null })).toBe('# Plans %%draft%%\n\nPay')
  })
})
test('heading numbers count from the highest heading the note has', () => {
  const view = parked('## Setup\n\nwords\n\n## Usage\n\n### Flags')
  setModes(view, { numbers: true })
  const numbers = [...view.contentDOM.querySelectorAll<HTMLElement>('[data-heading-number]')]
  expect(numbers.map((one) => one.dataset.headingNumber)).toEqual(['1', '2', '2.1'])
})
test('a formula over two lines shows as written, in the colour of a formula', () => {
  const view = parked('so $a +\nb$ holds, and $c$ too')
  expect(lines(view)[0]).toBe('so $a +')
  const shown = [...view.contentDOM.querySelectorAll('.cm-line')].slice(0, 2)
  expect(shown.map((line) => line.querySelectorAll('.math-inline, .katex').length > 0)).toEqual([false, true])
  const colour = (words: string) =>
    [...view.contentDOM.querySelectorAll('span')].find((one) => one.textContent === words)?.className
  expect(colour('a +')).toBeTruthy()
  expect(colour('a +')).toBe(colour('b'))
  expect(shown[1]?.textContent).toMatch(/^b\$ holds, and /)
})
test.each(['- ', '1. '])('%j typed in front of a maths block hides nothing below it', (marker) => {
  const view = noteView('‸$$\nx^2\n$$\n\n# Plans\n\nThe rest of the note.')
  for (const key of marker) typed(view, key)
  expect(view.state.doc.toString()).toBe(`${marker}$$\nx^2\n$$\n\n# Plans\n\nThe rest of the note.`)
  expect(view.contentDOM.textContent).toContain('Plans')
  expect(view.contentDOM.textContent).toContain('The rest of the note.')
})
