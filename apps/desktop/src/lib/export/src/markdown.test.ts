import { findLinks } from '@orden/markdown/links'
import { describe, expect, test } from 'vitest'
import { CORPUS } from './corpus.fixture'
import { linksWritten, toMarkdown } from './markdown'

const resolve = (link: { target: string }) => (link.target === 'Another note' ? 'Another note.md' : null)
describe('the note as it was written', () => {
  test('comes back character for character when nothing is asked of it', () => {
    expect(toMarkdown(CORPUS)).toBe(CORPUS)
  })
  test('keeps its front matter, which is the note’s own metadata', () => {
    expect(toMarkdown(CORPUS).startsWith('---\ntitle: Export corpus')).toBe(true)
  })
})
describe('every address in an exported text', () => {
  const link = ({ target }: { target: string }) =>
    ({ 'Why?.md': 'Why？.md', '/Why?.md': 'Why？.md', 'a?.png': '../a？.png' })[target] ?? null
  const forms = (note: string, picture: string) =>
    `[w](${note}#Head) [t][r] ![p](${picture}) [far](https://a.test/Why%3F.md)\n\n<img src="${picture}">\n\n[r]: ${note}\n`
  test('names the file as the export writes it, however its author wrote it', () => {
    expect(toMarkdown(`---\ncover: a%3F.png\n---\n${forms('/Why%3F.md', 'a%3F.png')}`, { link })).toBe(
      `---\ncover: ../a？.png\n---\n${forms('Why？.md', '../a？.png')}`,
    )
  })
  test('names it in a page too, whose pictures are found by the names of the space', () => {
    expect(linksWritten(forms('Why%3F.md', 'a%3F.png'), link)).toBe(forms('Why？.md', 'a%3F.png'))
  })
})
describe('wikilinks turned into real links', () => {
  const out = toMarkdown(CORPUS, { link: resolve })
  test('a resolved one becomes a relative markdown link', () => {
    expect(out).toContain('[Another note](Another%20note.md)')
  })
  test('an aliased one keeps the words it showed', () => {
    expect(out).toContain('[the other](Another%20note.md)')
  })
  test('one nothing resolves reads as the words it showed', () => {
    const text = toMarkdown('See [[Missing note|that one]] there.\n', { link: () => null })
    expect(text).toBe('See that one there.\n')
  })
  test('a heading inside the link comes along as a fragment', () => {
    const text = toMarkdown('See [[Note#The heading]].\n', { link: () => 'sub/Note.md' })
    expect(text).toBe('See [Note#The heading](sub/Note.md#The%20heading).\n')
    expect(findLinks(text)[0]).toMatchObject({ target: 'sub/Note.md', heading: 'The heading' })
  })
  test('a block inside the link comes along as a fragment', () => {
    const text = toMarkdown('See [[Note#^b1]].\n', { link: () => 'sub/Note.md' })
    expect(text).toBe('See [Note#^b1](sub/Note.md#^b1).\n')
  })
  test('a link within the note stays a link to its heading or block', () => {
    const text = toMarkdown('See [[#Goals]], [[#Goals|the goals]] and [[#^b1]].\n', {
      link: () => null,
    })
    expect(text).toBe('See [#Goals](#Goals), [the goals](#Goals) and [#^b1](#^b1).\n')
  })
  test('a picture or a clip nothing names as a note stays as it was written', () => {
    const source = 'See ![[shot.png|200]], ![[clip.mp4]] and ![[a cat.png|a cat]].\n'
    expect(toMarkdown(source, { link: () => null })).toBe(source)
  })
  test('a link in front matter stays a value YAML can read', () => {
    const source = [
      '---',
      'up: [[Plan]]',
      'related:',
      '  - [[Plan]]',
      'quoted: "[[Plan]] and more"',
      "single: '[[Plan]]'",
      'flow: [[[Plan]], [[Plan]]]',
      'with: [[Plan]] # parent',
      '---',
      'body [[Plan]]',
      '',
    ].join('\n')
    expect(toMarkdown(source, { link: () => 'Plan.md' })).toBe(
      [
        '---',
        "up: '[Plan](Plan.md)'",
        'related:',
        "  - '[Plan](Plan.md)'",
        'quoted: "[Plan](Plan.md) and more"',
        "single: '[Plan](Plan.md)'",
        "flow: ['[Plan](Plan.md)', '[Plan](Plan.md)']",
        "with: '[Plan](Plan.md)' # parent",
        '---',
        'body [Plan](Plan.md)',
        '',
      ].join('\n'),
    )
  })
  test('a link in a quoted front matter value keeps the quotes it sits in apart', () => {
    const source = '---\na: "[[Plan|say \\"hi\\"]]"\nb: \'[[Plan|it\'\'s]]\'\nc: [[Plan|it\'s "x"]]\n---\n'
    expect(toMarkdown(source, { link: () => 'Plan.md' })).toBe(
      `---\na: "[say \\"hi\\"](Plan.md)"\nb: '[it''s](Plan.md)'\nc: '[it''s "x"](Plan.md)'\n---\n`,
    )
  })
  test('a block inside the link reads back as that block', () => {
    const text = toMarkdown('See [[Note#^abc]].\n', { link: () => 'sub/Note.md' })
    expect(findLinks(text)[0]).toMatchObject({ target: 'sub/Note.md', block: 'abc' })
  })
  test('a link to a heading or block of the same note stays a link within it', () => {
    const text = toMarkdown('See [[#Local part]] and [[#^abc|that]].\n', { link: () => null })
    expect(findLinks(text)).toMatchObject([
      { target: '', heading: 'Local part' },
      { target: '', block: 'abc' },
    ])
  })
  test('an embed becomes a plain link, since no reader can inline a note', () => {
    const text = toMarkdown('![[Note]]\n', { link: () => 'Note.md' })
    expect(text).toBe('[Note](Note.md)\n')
  })
  test('a target with a hash or a question mark in it is written out', () => {
    const text = toMarkdown('[[Odd]]\n', { link: () => 'a#b?c.md' })
    expect(text).toBe('[Odd](a%23b%3Fc.md)\n')
  })
  test('everything that is not a wikilink is left alone', () => {
    const out2 = toMarkdown(CORPUS, { link: resolve })
    expect(out2).toContain('[link](https://orden.so)')
    expect(out2).toContain('![Pasted picture](assets/pic.png)')
    expect(out2).toContain('**bold**')
  })
})
describe('pictures pointed somewhere else', () => {
  const beside = (src: string) => (src === 'assets/pic.png' ? 'assets/pic.png' : null)
  test('a renamed picture keeps its words and its title', () => {
    const text = toMarkdown('![A cat](old/cat.png "Meow")\n', { picture: () => 'assets/cat.png' })
    expect(text).toBe('![A cat](assets/cat.png "Meow")\n')
  })
  test('one the caller says nothing about keeps the path the note wrote', () => {
    const text = toMarkdown('![A](one.png)\n\n![B](two.png)\n', {
      picture: (src) => (src === 'one.png' ? 'assets/one.png' : null),
    })
    expect(text).toBe('![A](assets/one.png)\n\n![B](two.png)\n')
  })
  test('a remote picture is left where it is when the caller says so', () => {
    expect(toMarkdown(CORPUS, { picture: beside })).toContain('![Remote picture](https://orden.so/remote.jpg)')
  })
  test('an angled source keeps its angles', () => {
    const text = toMarkdown('![A](<a space.png>)\n', { picture: () => 'assets/a space.png' })
    expect(text).toBe('![A](<assets/a space.png>)\n')
  })
  test('a path that gains a space gains the angles that keep it one path', () => {
    const text = toMarkdown('![A](p.png)\n', { picture: () => 'my assets/p.png' })
    expect(text).toBe('![A](<my assets/p.png>)\n')
  })
  test('picture syntax inside a fence is left alone, because it is an example', () => {
    const source = '```md\n![A](one.png)\n```\n\n![A](one.png)\n'
    const text = toMarkdown(source, { picture: () => 'assets/one.png' })
    expect(text).toBe('```md\n![A](one.png)\n```\n\n![A](assets/one.png)\n')
  })
  test('a plain link that happens to name a picture is not a picture', () => {
    const text = toMarkdown('[not a picture](one.png)\n', { picture: () => 'assets/one.png' })
    expect(text).toBe('[not a picture](one.png)\n')
  })
})
describe('both rewrites at once', () => {
  test('do not disturb each other’s offsets', () => {
    const source = 'See [[Another note]] and ![A](one.png) and [[Another note|again]].\n'
    const text = toMarkdown(source, {
      link: resolve,
      picture: () => 'assets/one.png',
    })
    expect(text).toBe(
      'See [Another note](Another%20note.md) and ![A](assets/one.png) and ' + '[again](Another%20note.md).\n',
    )
  })
})
describe('pictures and code', () => {
  const picture = () => 'assets/cat.png'
  test('a picture after a block holding a shorter fence is pointed at its copy', () => {
    const source = '````md\n```\n````\n\n![A cat](cat.png)\n'
    expect(toMarkdown(source, { picture })).toBe('````md\n```\n````\n\n![A cat](assets/cat.png)\n')
  })
  test('a picture in quoted code is left as the code wrote it', () => {
    const source = '> ```md\n> ![A cat](cat.png)\n> ```\n'
    expect(toMarkdown(source, { picture })).toBe(source)
  })
})
describe('a picture’s source moved', () => {
  const moved = { picture: (src: string) => `assets/${src}` }
  test('is the source, where its alt says the same', () => {
    expect(toMarkdown('![a](a)', moved)).toBe('![a](assets/a)')
    expect(toMarkdown('![ab](b)', moved)).toBe('![ab](assets/b)')
  })
  test('and not one in a code span over two lines, nor because of a backtick paragraphs away', () => {
    expect(toMarkdown('x\n\na `code\n![a](c.png)` b', moved)).toBe('x\n\na `code\n![a](c.png)` b')
    expect(toMarkdown('- a ` b\n- ![a](c.png) ` d', moved)).toBe('- a ` b\n- ![a](assets/c.png) ` d')
    expect(toMarkdown('lone ` tick\n\n![a](c.png) and ` tick', moved)).toBe(
      'lone ` tick\n\n![a](assets/c.png) and ` tick',
    )
  })
  test('and not one written as inline code', () => {
    expect(toMarkdown('see `![a](c.png)` and ![a](c.png)', moved)).toBe('see `![a](c.png)` and ![a](assets/c.png)')
  })
})
