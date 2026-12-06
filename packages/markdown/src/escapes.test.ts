import { describe, expect, test } from 'vitest'
import {
  editedWords,
  escapeText,
  headingWords,
  heldEscapes,
  plainWords,
  released,
  shownWords,
  typedWords,
  unescapedAt,
} from './escapes'
import { renderMarkdown } from './index'
import { readTask } from './task-line'

describe('plain text, as a note may hold it', () => {
  test('a dollar, a tilde, a caret and two percent signs are the characters', () => {
    expect(plainWords('Tickets $5-$10\nwait ~5 min or ~10 min\nx^2 and format is %%d')).toBe(
      'Tickets \\$5-\\$10\nwait \\~5 min or \\~10 min\nx\\^2 and format is %\\%d',
    )
    expect(renderMarkdown(plainWords('Tickets $5-$10, format is %%d\nrest'))).toBe(
      '<p>Tickets $5-$10, format is %%d<br>rest</p>\n',
    )
  })
  test('two equals signs are the characters, not a highlight; a list item stays a list item, and a heading-like line is words', () => {
    expect(plainWords('if a==b or c==d then\nx === y')).toBe('if a=\\=b or c=\\=d then\nx =\\=\\= y')
    expect(renderMarkdown(plainWords('if a==b or c==d then'))).toBe('<p>if a==b or c==d then</p>\n')
    expect(plainWords('- milk at ~2\n  * eggs $3\n1. one\n# not a heading')).toBe(
      '- milk at \\~2\n  * eggs \\$3\n1. one\n\\# not a heading',
    )
  })
  test('an indented line keeps its meaning', () => {
    const NBSP = '\u00a0'
    expect(plainWords('   # x\n  > x\nfoo\n   ---')).toBe('   \\# x\n  \\> x\nfoo\n   \\---')
    expect(renderMarkdown(plainWords('   # x\n\n  > x\n\nfoo\n   ---'))).toBe(
      '<p>   # x</p>\n<p>  &gt; x</p>\n<p>foo<br>   ---</p>\n',
    )
    const indented = plainWords('Sum:\n\n    total $5 or ~10\n\n\tand a tab')
    expect(indented).toBe(`Sum:\n\n${NBSP.repeat(4)}total \\$5 or \\~10\n\n${NBSP.repeat(4)}and a tab`)
    expect(renderMarkdown(indented)).toBe(
      `<p>Sum:</p>\n<p>${NBSP.repeat(4)}total $5 or ~10</p>\n<p>${NBSP.repeat(4)}and a tab</p>\n`,
    )
  })
  test('an indented bullet that no list is open for is words, and a nested one nests', () => {
    const NBSP = '\u00a0'
    const alone = plainWords('Steps\n\n\t* one [x]\n    - two')
    expect(alone).toBe(`Steps\n\n${NBSP.repeat(4)}\\* one \\[x\\]\n${NBSP.repeat(4)}\\- two`)
    expect(renderMarkdown(alone)).toBe(`<p>Steps</p>\n<p>${NBSP.repeat(4)}* one [x]<br>${NBSP.repeat(4)}- two</p>\n`)
    const nested = plainWords('- a\n    - b [x]\n\n    - c')
    expect(nested).toBe('- a\n    - b \\[x\\]\n\n    - c')
    expect(renderMarkdown(nested)).toContain('<li>a<ul>\n<li><p>b [x]</p>')
  })
  test('a bullet under an item that runs on to a second line still nests; a bare address still links', () => {
    const nested = plainWords('- a\n  more words\n    - b [x]')
    expect(nested).toBe('- a\n  more words\n    - b \\[x\\]')
    expect(renderMarkdown(nested)).toContain('<li>a<br>more words<ul>\n<li>b [x]</li>')
    expect(plainWords('see https://a.test/~al/_x_/ now')).toBe('see https://a.test/~al/_x_/ now')
  })
})
const PROSE = { addresses: true }
describe('a page’s text, as a note may hold it', () => {
  test('prose is prose; a marker that would be read as markup is escaped', () => {
    expect(escapeText('Schauen Sie sich das Cheatsheet an.')).toBe('Schauen Sie sich das Cheatsheet an.')
    expect(escapeText('see [1] and [2]')).toBe('see \\[1\\] and \\[2\\]')
    expect(escapeText('a ` and nothing to close it')).toBe('a \\` and nothing to close it')
    expect(escapeText('*emphasis*')).toBe('\\*emphasis\\*')
    expect(escapeText('_emphasis_')).toBe('\\_emphasis\\_')
  })
  describe('an escape that changes nothing', () => {
    test('is not written in front of an underscore inside a word; and is still written where the underscore can open emphasis; nor in front of a star that leans neither way', () => {
      expect(escapeText('cx_out and snake_case_name')).toBe('cx_out and snake_case_name')
      expect(escapeText('_start and end_')).toBe('\\_start and end\\_')
      expect(escapeText('a _ b')).toBe('a \\_ b')
      expect(escapeText('_out')).toBe('\\_out')
      expect(escapeText('out_')).toBe('out\\_')
      expect(escapeText('2 * 3 = 6')).toBe('2 * 3 = 6')
    })
    test('and is still written where the star could begin a list or a word; nor in front of a backslash that escapes nothing', () => {
      expect(escapeText('* item')).toBe('\\* item')
      expect(escapeText('  * item')).toBe('  \\* item')
      expect(escapeText('2*3*4')).toBe('2\\*3\\*4')
      expect(escapeText('rename *.md to *.txt')).toBe('rename \\*.md to \\*.txt')
      expect(escapeText('C:\\Users\\me')).toBe('C:\\Users\\me')
    })
    test('and is still written where the backslash would eat the marker after it', () => {
      expect(escapeText('C:\\*.md')).toBe('C:\\\\\\*.md')
      expect(escapeText('ends in \\')).toBe('ends in \\\\')
    })
  })
  describe('a run that is unmistakably markdown', () => {
    test('is kept as it was written; and a code span keeps what a fence would keep; unless a marker has a blank against it, where markdown stops reading one', () => {
      expect(escapeText('überfliegen Sie **kurz** das Dokument')).toBe('überfliegen Sie **kurz** das Dokument')
      expect(escapeText('ganz __fett__ gesagt')).toBe('ganz __fett__ gesagt')
      expect(escapeText('run `npm run dev` first')).toBe('run `npm run dev` first')
      expect(escapeText('the `<img>` tag')).toBe('the `<img>` tag')
      expect(escapeText('write `a_b` for it')).toBe('write `a_b` for it')
      expect(escapeText('2 ** 3 ** 4')).toBe('2 \\*\\* 3 \\*\\* 4')
      expect(escapeText('**half open')).toBe('\\*\\*half open')
    })
    test('unless there is more of the same marker against it; unless the words inside it are not words', () => {
      expect(escapeText('***drei***')).toBe('\\*\\*\\*drei\\*\\*\\*')
      expect(escapeText('**<img src=q>**')).toBe('\\*\\*\\<img src=q>\\*\\*')
      expect(escapeText('**[a](javascript:alert(1))**')).toBe('\\*\\*\\[a\\](javascript:alert(1))\\*\\*')
      expect(escapeText('**a\\**')).toBe('\\*\\*a\\\\\\*\\*')
      expect(escapeText('**a`b**')).toBe('\\*\\*a\\`b\\*\\*')
    })
    test('and the words around it are escaped as the text they are; and a wall of markers is escaped rather than read', () => {
      expect(escapeText('[1] **kurz** *lang*')).toBe('\\[1\\] **kurz** \\*lang\\*')
      expect(escapeText('````x````')).toBe('\\`\\`\\`\\`x\\`\\`\\`\\`')
      expect(escapeText(`${'`'.repeat(2000)}x`)).toBe(`${'\\`'.repeat(2000)}x`)
    })
  })
  describe('a marker that would open a block of its own', () => {
    test('is escaped where the text begins', () => {
      expect(escapeText('+ Lesen und üben Sie')).toBe('\\+ Lesen und üben Sie')
      expect(escapeText('# 1 der Liste')).toBe('\\# 1 der Liste')
      expect(escapeText('> sagte sie')).toBe('\\> sagte sie')
      expect(escapeText('- eins')).toBe('\\- eins')
      expect(escapeText('--- und weiter')).toBe('\\--- und weiter')
      expect(escapeText('=== und weiter')).toBe('\\=== und weiter')
      expect(escapeText('~~~ und weiter')).toBe('\\~~~ und weiter')
      expect(escapeText('1. eins')).toBe('1\\. eins')
      expect(escapeText('1) eins')).toBe('1\\) eins')
    })
    test('and is not where the same characters are punctuation', () => {
      expect(escapeText('-5 °C und +5 °C')).toBe('-5 °C und +5 °C')
      expect(escapeText('#hashtag')).toBe('#hashtag')
      expect(escapeText('sagte sie > mir')).toBe('sagte sie > mir')
      expect(escapeText('Kapitel 1. eins')).toBe('Kapitel 1. eins')
      expect(escapeText('Kapitel 1) eins')).toBe('Kapitel 1) eins')
    })
  })
  test('a bracket that would open a tag is escaped wherever it is', () => {
    expect(escapeText('a <img src=x onerror=alert(1)> b')).toBe('a \\<img src=x onerror=alert(1)> b')
    expect(escapeText('**kurz** <script>alert(1)</script>')).toBe('**kurz** \\<script>alert(1)\\</script>')
    expect(escapeText('a < b')).toBe('a < b')
  })
  test('a percent sign that would open or close a comment is escaped', () => {
    expect(escapeText('printf("%%d") and then printf("%%s") again')).toBe(
      'printf("%\\%d") and then printf("%\\%s") again',
    )
    expect(escapeText('%%%')).toBe('%\\%\\%')
    expect(escapeText('**a %% b** and %%')).toBe('\\*\\*a %\\% b\\*\\* and %\\%')
    expect(escapeText('100% sure, 50 % off')).toBe('100% sure, 50 % off')
  })
  test('a bare web address is kept as it was written', () => {
    expect(escapeText('see https://www.cs.cmu.edu/~bob/ now', PROSE)).toBe('see https://www.cs.cmu.edu/~bob/ now')
    expect(escapeText('https://ex.com/page#:~:text=hello', PROSE)).toBe('https://ex.com/page#:~:text=hello')
    expect(escapeText('at www.example.com/_next/x and https://ex.com/a?b=[1]&c=`d`.', PROSE)).toBe(
      'at www.example.com/_next/x and https://ex.com/a?b=\\[1\\]&c=\\`d\\`.',
    )
    expect(escapeText('a <https://ex.com/x>', PROSE)).toBe('a \\<https://ex.com/x>')
    expect(escapeText('(https://ex.com/a_b) and *ftp://ex.com/x*', PROSE)).toBe(
      '(https://ex.com/a_b) and \\*ftp://ex.com/x\\*',
    )
    expect(escapeText('https:// and mailto:a_b [x]', PROSE)).toBe('https:// and mailto:a_b \\[x\\]')
    expect(escapeText('https://ex.com/a%%b', PROSE)).toBe('https://ex.com/a%\\%b')
  })
  test('a dollar that would open or close maths is escaped; a doubled marker around a dollar is escaped rather than kept', () => {
    expect(escapeText('Tickets cost $5-$10 each', PROSE)).toBe('Tickets cost \\$5-\\$10 each')
    expect(escapeText('5$ or 10$', PROSE)).toBe('5\\$ or 10\\$')
    expect(escapeText('$$', PROSE)).toBe('\\$\\$')
    expect(escapeText('a $ b', PROSE)).toBe('a $ b')
    expect(escapeText('**$5** and **$6**', PROSE)).toBe('\\*\\*\\$5\\*\\* and \\*\\*\\$6\\*\\*')
  })
  test('an address is words unless the words are said to be prose; nothing in, nothing out', () => {
    const name = escapeText('https://player.test/v/__ab__/')
    expect(name).toBe('https://player.test/v/\\_\\_ab\\_\\_/')
    expect(renderMarkdown(`[${name}](https://player.test/v/__ab__/)`)).toBe(
      '<p><a class="url" href="https://player.test/v/__ab__/">https://player.test/v/__ab__/</a></p>\n',
    )
    expect(escapeText('')).toBe('')
  })
})
describe('words shown and written back', () => {
  test('the escapes come off, except in code', () => {
    expect(shownWords('Prices \\$5-\\$10 \\~5 a=\\=b x\\\\y `a\\$b`')).toBe('Prices $5-$10 ~5 a==b x\\y `a\\$b`')
  })
  test('and go back on, leaving what the writer meant as markup alone', () => {
    const shown = 'Prices $5-$10 ~5 min a==b **due** [the page](https://x.test/a) `a$b`'
    const written = typedWords(shown)
    expect(written).toBe('Prices \\$5-\\$10 \\~5 min a=\\=b **due** [the page](https://x.test/a) `a$b`')
    expect(shownWords(written)).toBe(shown)
    expect(renderMarkdown(written)).toBe(
      '<p>Prices $5-$10 ~5 min a==b <strong>due</strong> <a href="https://x.test/a">the page</a> <code>a$b</code></p>\n',
    )
  })
})
describe('a title edited and written back', () => {
  const cases = [
    ['read \\[key:\\: value\\] later', 'read', 'reread'],
    ['Read later \\#tips', 'Read', 'Look'],
    ['see \\[\\[y\\]\\] soon', 'soon', 'today'],
    ['a \\*b\\* c', 'c', 'd'],
    ['Prices \\$5-\\$10 \\~5 a=\\=b', 'Prices', 'Costs'],
  ] as const
  for (const [line, from, to] of cases) {
    test(line, () => {
      const before = readTask(`- [ ] ${line}`)
      const edited = shownWords(line).replace(from, to)
      const written = editedWords(line, edited)
      const after = readTask(`- [ ] ${written}`)
      expect(shownWords(after?.text ?? '')).toBe(edited)
      expect(after?.tags).toEqual(before?.tags)
      expect(after?.fields).toEqual(before?.fields)
      expect(renderMarkdown(written)).toBe(renderMarkdown(line).replace(from, to))
    })
  }
  test('what is typed new gets the escapes it needs, and an unchanged title is the line', () => {
    expect(editedWords('milk \\$3', 'milk $3')).toBe('milk \\$3')
    expect(editedWords('milk \\$3', 'milk $3 or ~5')).toBe('milk \\$3 or \\~5')
    expect(editedWords('a ~~b~~ ==c== x^2^', 'a ~~b~~ ==c== x^2^ d')).toBe('a ~~b~~ ==c== x^2^ d')
  })
})
describe('where the escapes taken off were', () => {
  test('is where each character stands in the words shown, code passed over', () => {
    const written = 'Tip \\#tips `a\\$b` \\@bob'
    const shown = shownWords(written)
    expect(shown).toBe('Tip #tips `a\\$b` @bob')
    expect(unescapedAt(written).map((at) => shown[at])).toEqual(['#', '@'])
    expect(unescapedAt('plain words')).toEqual([])
  })
})
describe('an escaped backtick', () => {
  test('opens no code; and an edit beside one keeps the line as it was', () => {
    expect(shownWords('1 \\` 2 \\` 3')).toBe('1 ` 2 ` 3')
    expect(released(heldEscapes('1 \\` 2 \\` 3'))).toBe('1 ` 2 ` 3')
    expect(shownWords('a \\\\`b` c')).toBe('a \\`b` c')
    const line = 'w b=`^\\`< z'
    const edited = 'w b=\\`< z'
    expect(shownWords(editedWords(line, edited))).toBe(edited)
  })
})
test('an edit anywhere in a line with backticks reads back as the edit', () => {
  const ALPHABET = ['a', ' ', '\\', '`', '$', '~', '^', '=', '%', '<', '#']
  let seed = 11
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648)
  const pick = (length: number) => Array.from({ length }, () => ALPHABET[next() % ALPHABET.length]).join('')
  for (let run = 0; run < 3000; run++) {
    const line = pick(3 + (next() % 10))
    const shown = shownWords(line)
    const from = next() % (shown.length + 1)
    const to = Math.min(shown.length, from + (next() % 3))
    const edited = shown.slice(0, from) + pick(next() % 3) + shown.slice(to)
    expect([line, edited, shownWords(editedWords(line, edited))]).toEqual([line, edited, edited])
  }
})
describe('the words a heading shows, as an outline lists it', () => {
  test('a link, a picture and a reference link show their words, not their address', () => {
    expect(headingWords('3a. [Lateral Raise Machine](https://example.com/a_(b)?x=1 "title")')).toBe(
      '3a. Lateral Raise Machine',
    )
    expect(headingWords('![the logo](logo.png) and [docs][ref] and [here][]')).toBe('the logo and docs and here')
    expect(headingWords('[a [nested] link](u) ends')).toBe('a [nested] link ends')
  })
  test('a footnote mark goes, so the outline shows the words around it', () => {
    expect(headingWords('How it calls[^call]')).toBe('How it calls')
    expect(headingWords('One [^1] and two[^two-b]')).toBe('One and two')
    expect(headingWords('Keep [^ this]')).toBe('Keep [^ this]')
  })
  test('a wiki link shows its alias, or its target when it has none', () => {
    expect(headingWords('See [[Some note#Part|the part]] and [[Other note]]')).toBe('See the part and Other note')
    expect(headingWords('![[picture.png]] [[note#h|]]')).toBe('picture.png note#h')
  })
  test('an autolink shows its address and an html tag goes', () => {
    expect(headingWords('Mail <me@example.com> or <https://orden.so/x> in <b>bold</b><br/><!-- note -->')).toBe(
      'Mail me@example.com or https://orden.so/x in bold',
    )
  })
  test('code loses its backticks and keeps every character inside', () => {
    expect(headingWords('Run `pnpm **test**` and ``a ` b`` and ` x `')).toBe('Run pnpm **test** and a ` b and x')
    expect(headingWords('[`code` link](u)')).toBe('code link')
  })
  test('emphasis, strike and highlight marks go, nested or not', () => {
    expect(headingWords('**bold** __strong__ *it* _em_ ~~gone~~ ==lit==')).toBe('bold strong it em gone lit')
    expect(headingWords('***both*** **_mixed_** *a **b** c* [**linked**](u)')).toBe('both mixed a b c linked')
  })
  test('an underscore or star inside words or sums is a character', () => {
    expect(headingWords('snake_case_name and 2*3 and a * b * c')).toBe('snake_case_name and 2*3 and a * b * c')
    expect(headingWords('file_name_ok _ alone ** loose')).toBe('file_name_ok _ alone ** loose')
  })
  test('an escape shows its character, which is never a mark', () => {
    expect(headingWords('\\*not it\\* and \\[not a link\\](u) and a\\_b')).toBe('*not it* and [not a link](u) and a_b')
    expect(headingWords('plain words')).toBe('plain words')
  })
})
