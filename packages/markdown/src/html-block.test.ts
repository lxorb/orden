import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { htmlBlockCard, ownMarkup } from './html-block'

test('a block of HTML is read in time that grows with its length, whatever is left open', () => {
  for (const piece of ['<a "', '<a \'"', '<a "\'"', '<!--', '<!', '<style>', '<style>a</style', '<a b=', '<'])
    expect(
      growth((count: number) => ownMarkup(piece.repeat(count)), 20_000),
      piece,
    ).toBeLessThan(GROWS_AT_MOST)
  expect(growth((count: number) => ownMarkup(`<a ${'b '.repeat(count)}>`), 20_000)).toBeLessThan(GROWS_AT_MOST)
}, 60_000)
test('a tag of any length is read', () => {
  const src = `data:image/png;base64,${'A'.repeat(12_000_000)}`
  expect(ownMarkup(`<img src=${src}>`)).toHaveLength(src.length + 12)
})
const BLOCK = '<div id="dial"></div>\n<script>document.title = "x"</script>'
describe('a block of the note’s own HTML that does something', () => {
  test('becomes a card that holds the block without running it', () => {
    const card = htmlBlockCard(BLOCK) ?? ''
    expect(card).toContain('class="embed-web embed-html"')
    expect(card).toContain('HTML')
    expect(card).toContain('data-srcdoc="&lt;div id=&quot;dial&quot;')
    expect(card).not.toContain('<script')
    expect(card).not.toContain('<div')
  })
  test('keeps the entities the block writes, so they still show as written when it runs', () => {
    const card = htmlBlockCard('<div>Type &lt;b&gt; here</div><script>x()</script>') ?? ''
    expect(card).toContain('Type &amp;lt;b&amp;gt; here')
  })
  test('and is a button rather than a link, having nowhere to send anybody; takes a fixed piece of room until it says how tall it is', () => {
    const card = htmlBlockCard(BLOCK) ?? ''
    expect(card).toContain('role="button"')
    expect(card).not.toContain('href')
    expect(htmlBlockCard(BLOCK)).toContain('--embed-height: 180px')
    expect(htmlBlockCard(BLOCK)).not.toContain('embed-wide')
  })
  test('HTML that only shows something is markup like any other', () => {
    for (const html of [
      '<div class="two-up">text</div>',
      '<details><summary>More</summary>text</details>',
      '<span style="color:red">red</span>',
      '<img src="x.png">',
      '<script>',
      '</script>',
      '',
    ]) {
      expect(htmlBlockCard(html), html).toBe(null)
    }
  })
  test('however the script was written', () => {
    for (const html of [
      '<SCRIPT>alert(1)</SCRIPT>',
      '<script type="module">alert(1)</script >',
      '<div></div><script src="thing.js"></script>',
      'text\n<script>\nalert(1)\n</script>\n',
    ]) {
      expect(htmlBlockCard(html), html).not.toBe(null)
    }
  })
})
