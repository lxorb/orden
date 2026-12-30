import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import headingTable from './heading-table.json'
import { renderMarkdown } from './index'
import {
  decodeTarget,
  embedKind,
  embedSize,
  encodeTarget,
  findLinks,
  foldName,
  formatWikilink,
  headingRows,
  isAudioTarget,
  isCanvasTarget,
  isImageTarget,
  isNoteTarget,
  isPdfTarget,
  isTabFile,
  isVideoTarget,
  isWebTarget,
  labelEnds,
  linkTarget,
  MOST_LINKS,
  pageFragment,
  parseWikilink,
  placeWritten,
  shownText,
  sizedAlt,
  wikilinkCannotName,
} from './links'
import { blocksOf } from './note-blocks'
import { sectionOf } from './sections'

const targets = (text: string) => findLinks(text).map((one) => one.target)
describe('what is between the brackets', () => {
  const NONE = { target: '', heading: null, block: null, alias: null, embed: false }
  test.each([
    ['Note', { target: 'Note' }, '[[Note]]'],
    ['  日本語 ', { target: '日本語' }, '[[日本語]]'],
    ['folder/Some Note.md', { target: 'folder/Some Note.md' }, '[[folder/Some Note.md]]'],
    ['Note|a | b', { target: 'Note', alias: 'a | b' }, '[[Note|a | b]]'],
    ['Note\\|shown', { target: 'Note', alias: 'shown' }, '[[Note|shown]]'],
    ['Note#Part\\|shown', { target: 'Note', heading: 'Part', alias: 'shown' }, '[[Note#Part|shown]]'],
    ['Note#^abc123', { target: 'Note', block: 'abc123' }, '[[Note#^abc123]]'],
    ['#Heading', { heading: 'Heading' }, '[[#Heading]]'],
    ['#^abc', { block: 'abc' }, '[[#^abc]]'],
  ])('%j is read and written back', (inner, wanted, written) => {
    const link = parseWikilink(inner)!
    expect(link).toEqual({ ...NONE, ...wanted })
    expect(formatWikilink(link)).toBe(written)
    expect(formatWikilink({ ...link, embed: true })).toBe(`!${written}`)
  })
  test('nothing to point at is not a link', () => {
    for (const inner of ['', '   ', '|only an alias']) expect(parseWikilink(inner)).toBeNull()
  })
  test('it shows its alias, or else its target', () => {
    expect(shownText(parseWikilink('Note|shown')!)).toBe('shown')
    expect(shownText(parseWikilink('Note#Heading')!)).toBe('Note#Heading')
    expect(linkTarget(parseWikilink('Note#^id')!)).toBe('Note#^id')
  })
  test('it cannot name what its own grammar or Obsidian takes for something else', () => {
    expect(['C# basics', 'a^b', 'a[b]', 'a]b', 'a|b'].map(wikilinkCannotName)).not.toContain(false)
    expect(['Plan', 'a (1)', 'folder/Plan', 'é ü', 'a&b'].map(wikilinkCannotName)).not.toContain(true)
  })
})
describe('what a target names', () => {
  test.each<[(target: string) => boolean, string[], string[]]>([
    [
      isNoteTarget,
      ['Note.md', '../other/Note.md', '#heading'],
      ['https://x.dev', 'mailto:a@b.dev', '//x.dev/a', 'javascript:alert(1)'],
    ],
    [isPdfTarget, ['paper.pdf', 'reading/Deep Learning.PDF', '  paper.pdf  '], ['paper', 'paper.pdf.md', 'pdf', '']],
    [isCanvasTarget, ['boards/Quarter.CANVAS', '  Board.canvas  '], ['Board', 'Board.canvas.md', 'canvas', '']],
    [isImageTarget, ['a/b/pic.PNG', 'drawing.svg', '  frame.apng  '], ['Note.md', 'Note', 'png', '']],
    [isAudioTarget, ['take.MP3', 'a/b/talk.m4a', '  memo.opus  '], ['Note.md', 'mp3', 'song.mp3.md']],
    [isVideoTarget, ['demo.mp4', 'clip.MOV'], ['']],
    [isWebTarget, ['reading/Svelte docs.URL', 'Svelte docs.webloc'], ['Svelte docs', 'Svelte docs.url.md', 'url', '']],
    [isTabFile, ['paper.pdf', 'Board.canvas', 'Svelte docs.url'], ['Note.md', 'shot.png', '', 'take.mp3']],
  ])('%o', (is, yes, no) => {
    expect(yes.filter((one) => !is(one))).toEqual([])
    expect(no.filter(is)).toEqual([])
  })
  test('an embed is one kind per file, a container read as what it usually holds', () => {
    const kinds = {
      'shot.png': 'image',
      'take.mp3': 'audio',
      'demo.mp4': 'video',
      'paper.pdf': 'pdf',
      'Board.canvas': 'canvas',
      'Another note': null,
      '': null,
      'a.webm': 'video',
      'a.weba': 'audio',
      'a.ogg': 'audio',
      'a.ogv': 'video',
    }
    for (const [target, kind] of Object.entries(kinds)) expect(embedKind(target)).toBe(kind)
  })
  test('the size an embed asks for is a width, or a width and a height, never words nor nothing', () => {
    expect(embedSize('300')).toEqual({ width: 300, height: null })
    expect(embedSize('300x200')).toEqual({ width: 300, height: 200 })
    for (const words of ['the sketch', '300 wide', 'x200', '', null, '0', '0x20']) expect(embedSize(words)).toBe(null)
  })
  test.each([
    ['|100x200', '', { width: 100, height: 200 }],
    ['\\|300', '', { width: 300, height: null }],
    ['a cat|300', 'a cat', { width: 300, height: null }],
    ['a|b', 'a|b', null],
    ['x|0', 'x|0', null],
    ['300', '300', null],
    ['', '', null],
  ])('the words of a picture %j hold a size after a bar', (alt, words, size) => {
    expect(sizedAlt(alt)).toEqual({ alt: words, size })
  })
  test('the page a fragment names is the number after page=, from the first page on', () => {
    expect(['page=3', 'PAGE=12', ' page=7 '].map(pageFragment)).toEqual([3, 12, 7])
    for (const not of [null, 'Some Heading', 'page', 'page=', 'page=3a', 'pages=3', 'page=0'])
      expect(pageFragment(not)).toBeNull()
  })
  test('is one name however its letters are composed, and whatever its case', () => {
    expect(foldName('U\u0308bersicht')).toBe(foldName('\u00dcbersicht'))
    expect(foldName('\u00dcBERSICHT')).toBe(foldName('U\u0308bersicht'))
  })
})
describe('finding the links in a note', () => {
  test.each([
    ['see [[ Other Note ]] and ![[C|c]]', ['Other Note', 'C']],
    ['see [the note](notes/Other.md) here', ['notes/Other.md']],
    ['[x](<My Note.md>) [y](My%20Other.md#a)', ['My Note.md', 'My Other.md']],
    ['[x](https://x.dev) [y](mailto:a@b.dev)', []],
    ['```\n[[Note]]\n```\n[[Real]]', ['Real']],
    ['```\n~~~\n[[Inside]]\n~~~\n```\n[[Real]]', ['Real']],
    ['```\n[[One]]\n```ts\n[[Two]]\n```\n[[Real]]', ['Real']],
    ['> ```\n> [[Example]]\n> ```\n\n[[Real]]\n', ['Real']],
    ['Words.\n\n    [[Example]]\n\n[[Real]]\n', ['Real']],
    ['- a\n  ```\n  [[Example]]\n  ```\n- [[Real]]\n', ['Real']],
    ['````md\n```\n````\n[[Plan]]', ['Plan']],
    ['```a`b\n[[Plan]]', ['Plan']],
    ['```x```\n[[Target]] and [l](Other.md)\n', ['Target', 'Other.md']],
    ['```\n``` ^a b\n```\n\n[[L]] words\n', ['L']],
    ['---\nscript: |\n  ```\nup: "[[Up]]"\n---\n- [ ] t [[L]]\n', ['Up', 'L']],
    ['write `[[Note]]` to link', []],
    ['`a` [[Note]] `b`', ['Note']],
    ['\\` [[Note]] `b`', ['Note']],
    ['\\\\` [[Note]] `b`', []],
    ['`a\\` [[Note]] `b`', ['Note']],
    ['`` `[[Plan]]`', []],
    ['`` [[Plan]]', ['Plan']],
    ['`` a ``` ` [[Hidden]] `` [[Real]]', ['Real']],
    ['\\[[Note]] \\[label](Note.md)', []],
    ['# See [[Note]]\n- and [[Other]]\n> [[Quoted]]', ['Note', 'Other', 'Quoted']],
    ['[[a]b]]', []],
    ['[S](C%23.md) [S](Why%3F.md) [S](a%2520b.md)', ['C#.md', 'Why?.md', 'a%20b.md']],
    ['[a](One.md   "title"  ) [b](<Two.md>   )', ['One.md', 'Two.md']],
    ['[x](a%20(1).md) [x](a((1)).md) [x](a(1).md "t")', ['a (1).md', 'a((1)).md', 'a(1).md']],
    ['[x](a\\(1.md) [x](a)1).md)', ['a(1.md', 'a']],
    ['[x](a(1.md)', []],
    ['[a[b]c](d.md) [a\\]b](e.md)', ['d.md', 'e.md']],
    ['[a[b](c.md)d](e.md)', ['c.md']],
    ['[[a]](b.md) [x [[c]] y](d.md)', ['a', 'c']],
    ['[x](a b.md) [x](<a<b>)', []],
    ['[x]([[a]])', ['[[a]]']],
    ['[x](http://a/[[b]])', []],
    ['[[\\]](x)', ['\\']],
    ['[x](a\ufeffb.md) [x](a\u0085b.md)', ['a\u0085b.md']],
    [`[a](${'x'.repeat(1000)}.md) [${'x'.repeat(1000)}](a.md)`, []],
  ])('%j', (text, wanted) => {
    expect(targets(text)).toEqual(wanted)
  })
  test.each([
    ['first\nsee [[ Note ]]', 'wikilink', '[[ Note ]]', 'Note', null, null],
    ['| [[Note\\|shown]] |', 'wikilink', '[[Note\\|shown]]', 'Note', null, 'shown'],
    ['[[#Heading]]', 'wikilink', '[[#Heading]]', '', 'Heading', null],
    ['[x](<My Note.md>)', 'markdown', '[x](<My Note.md>)', 'My Note.md', null, 'x'],
    ['[y](C%23.md#Q&A:%20why%3F)', 'markdown', '[y](C%23.md#Q&A:%20why%3F)', 'C%23.md', 'Q&A: why?', 'y'],
    ['[z](a.md#50%%20off)', 'markdown', '[z](a.md#50%%20off)', 'a.md', '50% off', 'z'],
    ['[p]: <My Plan.md#Goals> "Plan"\n', 'markdown', '[p]: <My Plan.md#Goals> "Plan"', 'My Plan.md', 'Goals', 'p'],
  ])('in %j says where it is and where its target is written', (text, kind, whole, target, heading, alias) => {
    const [link] = findLinks(text)
    expect(link).toMatchObject({ kind, heading, alias })
    expect(text.slice(link!.from, link!.to)).toBe(whole)
    expect(text.slice(link!.targetFrom, link!.targetTo)).toBe(target)
  })
  test('one in a quoted front matter value is read the way the value means it', () => {
    const note = `---\nup: '[[Bob''s plan#It''s|Bob''s]] "x"'\nby: "[[A \\"B\\"]] [x](C%20\\\\D.md)"\nnot: '[[open''s]]\n---\n[[Bob''s]]\n`
    const found = findLinks(note).map((one) => [
      one.target,
      one.heading,
      one.alias,
      note.slice(one.targetFrom, one.targetTo),
    ])
    expect(found).toEqual([
      ["Bob's plan", "It's", "Bob's", "Bob''s plan"],
      ['A "B"', null, null, 'A \\"B\\"'],
      ['C \\D.md', null, 'x', 'C%20\\\\D.md'],
      ["open''s", null, null, "open''s"],
      ["Bob''s", null, null, "Bob''s"],
    ])
  })
  test('a picture is an embed, one in a label leaves the link a link, and a backslash escapes only the bang', () => {
    const embeds = (text: string) => findLinks(text).map((one) => [one.target, one.embed])
    expect(embeds('[[A]] ![[B]]')).toEqual([
      ['A', false],
      ['B', true],
    ])
    expect(embeds('[![i](p.png)](e.md) \\![x](a.md)')).toEqual([
      ['e.md', false],
      ['p.png', true],
      ['a.md', false],
    ])
  })
  test('goes as far as its ceiling, and no further', () => {
    expect(MOST_LINKS).toBe(5000)
    expect(findLinks('[[A]] '.repeat(8000))).toHaveLength(MOST_LINKS)
  })
  test('takes linear time, whatever never closes and whatever hides words in a long paragraph', () => {
    linearly((n) => findLinks('$x$ <!-- c --> [[A]]\n'.repeat(n)), 20_000)
    expect(linearly((n) => findLinks(`[a](b${' '.repeat(n)}x`), 100_000)).toEqual([])
    expect(linearly((n) => findLinks(`[a](<b>${' '.repeat(n)}"t" x`), 100_000)).toEqual([])
    expect(linearly((n) => findLinks('[a]('.repeat(n)), 5000)).toEqual([])
    expect(linearly((n) => findLinks(`[a](${'('.repeat(n)}`), 100_000)).toEqual([])
    expect(linearly((n) => findLinks('a['.repeat(n)), 50_000)).toEqual([])
  }, 60_000)
  test('each bracket is matched to the one that closes it', () => {
    expect([...labelEnds('[a[b]c]')].sort()).toEqual([
      [0, 6],
      [2, 4],
    ])
    expect([...labelEnds('[a[b](c)d]')]).toEqual([[2, 4]])
    expect([...labelEnds('[[a]')]).toEqual([[1, 3]])
    expect(labelEnds('[a\\]b]').get(0)).toBe(5)
  })
})
describe('a markdown target', () => {
  test('what encodeTarget writes reads back as the same name', () => {
    for (const name of [
      'C#.md',
      'Why?.md',
      'a (1).md',
      '100%.md',
      'a%20b.md',
      'a[b].md',
      'é ü.md',
      're:view.md',
      'a|b.md',
      'tick`s.md',
      '$x$ y.md',
      'a\u00a0b.pdf',
      'Shot 9.41\u202fAM.png',
      'tab\there.pdf',
      'a\\_b.pdf',
      '<x>.pdf',
    ]) {
      expect(decodeTarget(encodeTarget(name))).toBe(name)
      expect(targets(`[S](${encodeTarget(name)})`)).toEqual([name])
    }
  })
  test('a percent that escapes nothing is a percent', () => {
    expect(['100%', 'a%20b%', '%FF.md'].map(decodeTarget)).toEqual(['100%', 'a b%', '%FF.md'])
  })
  test.each([
    ['Plan.md', 'Plan.md', null, null],
    ['Trip%20plans.md#To%20pack', 'Trip plans.md', 'To pack', null],
    ['C%23.md#%5Eday-1', 'C#.md', null, 'day-1'],
    ['Plan#a#b', 'Plan', 'a#b', null],
    ['#Later', '', 'Later', null],
    ['Plan.md#', 'Plan.md', null, null],
    ['', '', null, null],
  ])('%j points to %j, its heading %j or its block %j', (address, target, heading, block) => {
    expect(placeWritten(address)).toEqual({ target, heading, block })
  })
  test.each([
    ['Café/Ünïcode 日本.md', 'Café/Ünïcode%20日本.md'],
    ['re:view (1)#2?.md', 're%3Aview%20%281%29%232%3F.md'],
    ['https://example.com/a%20b.png?w=2&h=3#top', 'https://example.com/a%20b.png?w=2&h=3#top'],
    ['mailto:me@example.com?subject=Hi', 'mailto:me@example.com?subject=Hi'],
    ['https://example.com/a b (1).png', 'https://example.com/a%20b%20%281%29.png'],
    ['https://example.com/<x>|`y`', 'https://example.com/%3Cx%3E%7C%60y%60'],
  ])('%j is written %j', (name, written) => {
    expect(encodeTarget(name)).toBe(written)
  })
})
describe('the part of a note a link points into', () => {
  test.each(headingTable as [string, [string, number][]][])(
    'the headings of %j are %j, and the page draws them',
    (note, rows) => {
      expect(headingRows(note).map((one) => [one.text, one.line])).toEqual(rows)
      expect(renderMarkdown(note).match(/<h\d/g) ?? []).toHaveLength(rows.length)
    },
  )
  test('a hash with no space after it, or a space of another kind, opens no heading', () => {
    expect(headingRows('a\r\n#\r\nb\r\n#\u00a0Title\n')).toEqual([])
  })
  test.each([
    ['# One\n\nfirst\n\n# Two\n\nsecond\n', 'Two', '# Two\n\nsecond'],
    ['# One\n\nfirst\n', 'Nowhere', null],
    ['# C# and F# #\n\nwords\n', 'C# and F#', '# C# and F# #\n\nwords'],
    ['# One\n\n- a\n  ```\n  # Two\n  ```\n', 'One', '# One\n\n- a\n  ```\n  # Two\n  ```'],
    ['# One\n\n- a\n  ```\n  # Two\n  ```\n', 'Two', null],
    ['---\nsnippet: |\n  ```\n---\n# Books\n\nDune\n', 'Books', '# Books\n\nDune'],
    ['---\n# Books\nstatus: draft\n---\n# Books\n\nDune\n', 'Books', '# Books\n\nDune'],
    ['# Title\r\n\r\npara ^abc1\r\n', 'Title', '# Title\r\n\r\npara ^abc1'],
    ['words\n', null, 'words\n'],
  ])('of %j, the section %j', (note, heading, wanted) => {
    expect(sectionOf(note, { heading, block: null })).toBe(wanted)
  })
  test.each([
    ['## Prices\n| Item |\n| --- |\n| Desk |\n\n^id\n\nmore', '| Item |\n| --- |\n| Desk |'],
    ['## Setup\n```sh\nnpm i\n```\n\n^id\n', '```sh\nnpm i\n```'],
    ['## Snippet\n\n```js\nrun()\n```\n^id\n', '```js\nrun()\n```'],
    ['## Goals\nShip by May. ^id\n\n## Risks\n', 'Ship by May.'],
    ['## Risks\nHiring is slow. ^id\n## Budget\nTen.\n', 'Hiring is slow.'],
    ['- milk\n- the bank ^id\n  - the fees\n- the trip\n', '- the bank\n  - the fees'],
    ['- milk\n- the bank\n  about fees ^id\n- the trip\n', '- the bank\n  about fees'],
    ['# Shopping\n\n- milk\n- eggs\n\n^id\n', '- milk\n- eggs'],
    ['1. one\n2. two\n\n^id\n', '1. one\n2. two'],
    ['- [ ] call\n  - say hi\n- [ ] write\n\n^id\n', '- [ ] call\n  - say hi\n- [ ] write'],
    ['words\n', null],
  ])('of %j, the block named id is %j', (note, wanted) => {
    expect(sectionOf(note, { heading: null, block: 'id' })).toBe(wanted)
  })
  test('a code block an older build named on its closing fence is still found', () => {
    expect(sectionOf('```py\nprint(1)\n\nprint(2)\n``` ^id\n', { heading: null, block: 'id' })).toContain('print(2)')
  })
  test('the blocks a note offers to name leave out its front matter', () => {
    const note = '---\ntitle: Week\ntags: [a]\n---\n\nCall the bank\n\nPay rent\n'
    expect(blocksOf(note).map((block) => block.text)).toEqual(['Call the bank', 'Pay rent'])
  })
})
describe('a link drawn', () => {
  test.each([
    ['[a](b)', '<a href="b">a</a>'],
    ['[a](<b c>)', '<a href="b%20c">a</a>'],
    ['[a](b "t")', '<a href="b" title="t">a</a>'],
    ['[a](b (t))', '<a href="b" title="t">a</a>'],
    ['[a](b(c))', '<a href="b(c)">a</a>'],
    ['[a](b\\)c)', '<a href="b)c">a</a>'],
    ['[a]( b )', '<a href="b">a</a>'],
    ['[a]()', 'a'],
    ['[a](b)c)', '<a href="b">a</a>c)'],
    ['[a [b] c](d)', '<a href="d">a [b] c</a>'],
    ['![i](data:image/png;base64,AAAA)', '<img src="data:image/png;base64,AAAA" alt="i">'],
  ])('%j', (source, link) => {
    expect(renderMarkdown(source)).toBe(`<p>${link}</p>\n`)
  })
  test('is no link where its parentheses do not close, as in cmark', () => {
    for (const source of ['[a](b (t(u)))', '[a](((b)c d)', '[a](b( "t")', `[a](${'('.repeat(33)}b${')'.repeat(33)})`])
      expect(renderMarkdown(source)).not.toContain('<a ')
    expect(renderMarkdown(`[a](${'('.repeat(32)}b${')'.repeat(32)})`)).toContain('<a ')
  })
  test('takes linear time where nothing closes', () => {
    const quick = (source: string, size: number) => linearly((n) => renderMarkdown(source.repeat(n)), size)
    expect(quick('[a](', 25_000)).not.toContain('<a ')
    expect(quick('![a](', 20_000)).not.toContain('<img')
    expect(quick('[a](x (', 15_000)).not.toContain('<a ')
    expect(quick('[a](<', 20_000)).not.toContain('<a ')
    expect(quick('[a](<x>', 15_000)).not.toContain('<a ')
    expect(quick('[a](x)', 16_000).split('<a ')).toHaveLength(16_001)
  }, 60_000)
})
