import { describe, expect, test } from 'vitest'
import { growth, GROWS_AT_MOST } from '../../../scripts/growth'
import { sizedAlt } from './links'
import { pictureEdits, pictureLinks, pictureSource, picturesMoved, pictureWritten } from './pictures-written'

const HASH = 'ab'.repeat(32)
const NOTE = [
  '---',
  'cover: front.png',
  '---',
  '# Plots',
  '',
  '![The plot](assets/fig%201.png)',
  '![[fig2.png|300]] and ![[fig3.png|Cat]]',
  '<img src="assets/f4.png" alt="x">',
  `![](https://orden.so/i/${HASH}.png)`,
  '![](https://example.com/x.png)',
  '![](data:image/png;base64,iVBORw0KGgo=)',
  '[only a link](assets/x.png)',
  '![[Other note]]',
  '![](paper.pdf)',
  '',
].join('\n')
describe('the pictures a note shows', () => {
  test('are its markdown pictures, picture embeds and picture tags, and nothing else', () => {
    expect(pictureLinks(NOTE).map((one) => [one.written, one.target])).toEqual([
      ['markdown', 'assets/fig 1.png'],
      ['wikilink', 'fig2.png'],
      ['wikilink', 'fig3.png'],
      ['tag', 'assets/f4.png'],
      ['markdown', `https://orden.so/i/${HASH}.png`],
      ['markdown', 'https://example.com/x.png'],
      ['markdown', 'data:image/png;base64,iVBORw0KGgo='],
    ])
  })
  test('are told apart by where their bytes are', () => {
    expect(pictureSource(`https://orden.so/i/${HASH}.png`)).toEqual({ kind: 'kept', hash: HASH })
    expect(pictureSource(`/i/${HASH}.webp`)).toEqual({ kind: 'kept', hash: HASH })
    expect(pictureSource(`assets/${HASH}.png`)).toEqual({ kind: 'kept', hash: HASH })
    expect(pictureSource('https://example.com/x.png')).toEqual({ kind: 'remote' })
    expect(pictureSource('data:image/png;base64,AA==')).toEqual({ kind: 'data', type: 'image/png' })
    expect(pictureSource('assets/plot.png')).toEqual({ kind: 'local', path: 'assets/plot.png' })
    expect(pictureSource('C:\\Users\\me\\plot.png')).toEqual({ kind: 'local', path: 'C:\\Users\\me\\plot.png' })
    expect(pictureSource('/home/me/plot.png')).toEqual({ kind: 'local', path: '/home/me/plot.png' })
  })
})
describe('a picture moved to its uploaded address', () => {
  const moved = new Map([
    ['assets/fig 1.png', 'https://orden.so/i/1.png'],
    ['fig2.png', 'https://orden.so/i/2.png'],
    ['fig3.png', 'https://orden.so/i/3.png'],
    ['assets/f4.png', 'https://orden.so/i/4.png'],
  ])
  test('is written the way the editor writes a pasted picture, keeping its description', () => {
    const after = picturesMoved(NOTE, moved)
    expect(after).toContain('![The plot](https://orden.so/i/1.png)')
    expect(after).toContain('![](https://orden.so/i/2.png) and ![Cat](https://orden.so/i/3.png)')
    expect(after).toContain('<img src="https://orden.so/i/4.png" alt="x">')
    expect(after).toContain('[only a link](assets/x.png)')
    expect(after).toContain('cover: front.png')
  })
  test('changes only the pictures, as edits over the note', () => {
    const edits = pictureEdits(NOTE, moved)
    expect(edits).toHaveLength(4)
    let out = NOTE
    for (const edit of [...edits].reverse()) out = out.slice(0, edit.from) + edit.insert + out.slice(edit.to)
    expect(out).toBe(picturesMoved(NOTE, moved))
    expect(picturesMoved(NOTE, new Map())).toBe(NOTE)
  })
  test.each([
    '```html\n<img src="fig2.png">\n```',
    '    <img src="fig2.png">',
    'Write `<img src="fig2.png">` there',
    'a <!-- <img src="fig2.png"> --> b',
    '<!--\n<img src="fig2.png">\n-->',
    '$$\n<img src="fig2.png">\n$$',
    '$<img src="fig2.png">$',
    '$$<img src="fig2.png">$$',
    '![x <img src="fig2.png">](u)',
    '\\<img src="fig2.png">',
    '[[Note|<img src="fig2.png">]]',
    '<img data-src="fig2.png">',
    '<img alt="see src=\'fig2.png\'">',
  ])('leaves alone what is no picture: %j (lxorb/orden-issues#3351)', (text) => {
    expect(picturesMoved(`![](fig2.png)\n\n${text}\n`, moved)).toBe(`![](https://orden.so/i/2.png)\n\n${text}\n`)
  })
  test.each([
    '<img\n  alt="x"\n  src="fig2.png">',
    "<div>\n<img src='fig2.png'>\n</div>",
    '<div>\n`<img src="fig2.png">`\n</div>',
    '<pre><code>\n<img src="fig2.png">\n</code></pre>',
    '<img alt="`" src="fig2.png"> and `x`',
    '<!-- a --><img src="fig2.png">',
    '| <img src="fig2.png"> | b |\n| --- | --- |',
    '- a\n  > <img src=fig2.png>',
    '<img data-src="other.png" src="fig2.png">',
  ])('finds the picture of a tag: %j', (text) => {
    expect(picturesMoved(text, moved)).toBe(text.replace('fig2.png', 'https://orden.so/i/2.png'))
  })
  test('is looked for in time that grows with the note, whatever is left open', () => {
    for (const piece of ['<img src="a.png" ', '<img ', '<img "', '<img \'"'])
      expect(
        growth((count: number) => pictureLinks(`<div>${piece.repeat(count)}`), 10_000),
        piece,
      ).toBeLessThan(GROWS_AT_MOST)
  }, 60_000)
})
describe('a picture a tool writes into a note (lxorb/orden-issues#1959)', () => {
  test('carries its words and size the way the editor reads them back', () => {
    const address = `https://orden.so/i/${HASH}.png`
    const line = pictureWritten(address, ' The [x]\nplot ', 320, 200)
    expect(line).toBe(`![The \\[x\\] plot|320x200](${address})`)
    expect(pictureLinks(line).map((one) => one.target)).toEqual([address])
    expect(sizedAlt('The \\[x\\] plot|320x200').size).toEqual({ width: 320, height: 200 })
    expect(pictureWritten(address, 'Plot', 300)).toBe(`![Plot|300](${address})`)
    expect(pictureWritten(address)).toBe(`![](${address})`)
    expect(pictureWritten('assets/fig 1.png', 'a')).toBe('![a](assets/fig%201.png)')
  })
})
