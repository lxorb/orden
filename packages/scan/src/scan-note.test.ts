import { describe, expect, test, vi } from 'vitest'
import { readCanvas } from '@orden/markdown/canvas'
import { scanCanvas } from './scan-canvas'
import { scanNote, scanShortcut } from './scan-note'

describe('reading a note for the index', () => {
  test('finds its headings, its blocks and its links', () => {
    const note = scanNote('ideas/Plan.md', '# Plan\n\nSee [[Other]] and [x](../notes/Third.md). ^abc123\n\n## Later\n')
    expect(note.name).toBe('Plan')
    expect(note.headings).toEqual(['Plan', 'Later'])
    expect(note.blocks).toEqual(['abc123'])
    expect(note.links.map((link) => link.target)).toEqual(['Other', '../notes/Third.md'])
  })
  test('says when it holds a database, as the Rust scan does, and only then', () => {
    const holds = (body: string) => scanNote('Dash.md', body).bases === true
    expect(holds('# Dash\n\n```base\nviews: []\n```\n')).toBe(true)
    expect(holds('> ~~~~ base\n> views: []\n> ~~~~\n')).toBe(true)
    expect(holds('# Dash\n\n```baseball\n```\n')).toBe(false)
    expect(holds('# Dash\n\nbase\n')).toBe(false)
    expect('bases' in scanNote('Plain.md', '# Plain\n')).toBe(false)
  })
  test('counts definitions, pictures in a label and labels over two lines, and nothing in HTML or maths, as the Rust scan does', () => {
    const links = scanNote(
      'Note.md',
      `Intro [one](One.md) and a picture link [![chart](chart.png)](Two.md).

A label that [runs over
a line](Three.md) ends here.

[four]: Four.md "The fourth"
[^note]: Not.md
[web]: https://example.com

<!-- [hidden](Hidden1.md) -->

<pre>
[hidden](Hidden2.md)
</pre>

$$
[hidden](Hidden3.md)
$$

Inline $[hidden](Hidden4.md)$ maths and a comment <!-- [hidden](Hidden5.md) --> here, and [[Five]].

Costs $5 and [six](Six.md) $10.
`,
    ).links
    expect(links.map((one) => one.target)).toEqual([
      'One.md',
      'Two.md',
      'chart.png',
      'Three.md',
      'Four.md',
      'Five',
      'Six.md',
    ])
    expect(links.find((one) => one.target === 'Three.md')?.line).toBe(2)
    expect(links.find((one) => one.target === 'Four.md')?.alias).toBe('four')
  })
  test.each([
    ['---\naliases: [Roadmap, The plan]\n---\n', ['Roadmap', 'The plan']],
    ['---\naliases:\n  - Roadmap\n  - The plan\n---\n', ['Roadmap', 'The plan']],
    ['---\naliases:\n- Roadmap\n---\n', ['Roadmap']],
    ['---\r\naliases:\r\n  - Foo\r\n  - Bar\r\n---\r\nbody\r\n', ['Foo', 'Bar']],
    ['---\naliases: Roadmap\n---\n', ['Roadmap']],
    ['---\naliases: ["One", \'Two\']\n---\n', ['One', 'Two']],
    ['# Plan\n', []],
    ['---\ntitle: Plan\n---\n', []],
    ['---\nexport:\n  aliases: [One]\n---\n', []],
  ])('%j is also called %j', (body, aliases) => {
    expect(scanNote('Plan.md', body).aliases).toEqual(aliases)
  })
  test('reads the front matter tags of a note written with CRLF endings', () => {
    expect(scanNote('N.md', '---\r\ntags:\r\n  - work\r\n---\r\nx #orden\r\n').tags).toEqual(['work', 'orden'])
  })
})
describe('reading a canvas for the index', () => {
  const card = (id: string, more: object) => ({ id, x: 0, y: 0, width: 1, height: 1, ...more })
  const canvas = JSON.stringify({
    nodes: [
      card('a', { type: 'text', text: '# not a link' }),
      card('b', { type: 'file', file: 'ideas/Plan.md' }),
      card('c', { type: 'file', file: 'Notes.md', subpath: '#Later' }),
      card('d', { type: 'file', file: 'x.md', subpath: '#^abc123' }),
      card('e', { type: 'link', url: 'https://example.com' }),
    ],
    edges: [],
  })
  test('has its whole name, a link for each card of a file, and no heading, block or alias of its own', () => {
    const read = scanCanvas('boards/Board.canvas', canvas)
    expect(read).toMatchObject({ name: 'Board.canvas', headings: [], blocks: [], aliases: [], icon: null })
    expect(read.links.map(({ kind, target, heading, block }) => [kind, target, heading, block])).toEqual([
      ['wikilink', '/ideas/Plan.md', null, null],
      ['wikilink', '/Notes.md', 'Later', null],
      ['wikilink', '/x.md', null, 'abc123'],
    ])
  })
  test.each([
    ['{"nodes":[],"edges":[],"orden":{"version":1,"icon":"rocket"}}', 'rocket'],
    ['{"nodes":[],"edges":[],"orden":{"icon":"🚀"}}', '🚀'],
    ['{"orden":{"icon":"  "}}', null],
    ['{"orden":{"icon":7}}', null],
    ['not json', null],
    ['{"orden":{"ink":[[1]],"version":1,"icon":"rocket"},"nodes":[]}', 'rocket'],
    ['{"orden":{"ink":[[1],"version":1,"icon":"rocket"},"nodes":[]}', null],
  ])('%s wears %s', (file, icon) => {
    expect(scanCanvas('Board.canvas', file)).toMatchObject({ path: 'Board.canvas', icon, links: [], aliases: [] })
  })
  test('reads the cards and the icon of a plane without reading its ink', () => {
    const ink = Array.from({ length: 10_000 }, (_, one) => ({
      id: `s${one}`,
      tool: 'pen',
      color: 'ink',
      size: 3,
      points: Array.from({ length: 60 }, (_, at) => Math.round((one + at) * 13.7) / 10),
    }))
    const plane = JSON.stringify({
      nodes: [
        card('a', { type: 'file', file: 'Plan.md', subpath: '#Later' }),
        card('b', { type: 'text', text: 'a card with [[words]]' }),
      ],
      edges: [],
      orden: { version: 1, icon: 'rocket', iconColor: 'violet', ink },
    })
    const parse = vi.spyOn(JSON, 'parse')
    const read = scanCanvas('Board.canvas', plane)
    const parsed = parse.mock.calls.reduce((sum, [text]) => sum + text.length, 0)
    parse.mockRestore()
    expect(parsed).toBeLessThan(plane.length / 1000)
    const whole = readCanvas(plane)
    expect(read.icon).toBe(whole.icon)
    expect(read.iconColor).toBe(whole.iconColor)
    expect(read.links.map((link) => [link.target, link.heading])).toEqual([['/Plan.md', 'Later']])
  })
  test('stops at the icon of a plane in the order this app writes one', () => {
    const cards = '"nodes":[{"id":"a","type":"file","x":0,"y":0,"width":1,"height":1,"file":"Plan.md"}]'
    const orden = '"orden":{"version":1,"icon":"rocket","iconColor":"violet","ink":[[[['
    const read = scanCanvas('Board.canvas', `{${cards},"edges":[],${orden}`)
    expect(read.icon).toBe('rocket')
    expect(read.iconColor).toBe('violet')
    expect(read.links.map((link) => link.target)).toEqual(['/Plan.md'])
  })
})
describe('reading a website for the index', () => {
  const url = '[InternetShortcut]\nURL=https://svelte.dev/docs\nOrden-Icon=https://svelte.dev/favicon.png\n'
  test('carries the favicon out of its Orden-Icon key', () => {
    const site = scanShortcut('Reading/Svelte docs.url', url)
    expect(site.name).toBe('Svelte docs.url')
    expect(site.favicon).toBe('https://svelte.dev/favicon.png')
    expect(site.address).toBe('https://svelte.dev/docs')
    expect(site.url).toBeNull()
    expect(site.icon).toBeNull()
    expect(site.links).toEqual([])
  })
  test('and the plain globe where there is no mark yet', () => {
    const bare = scanShortcut('A.url', '[InternetShortcut]\nURL=https://a.example/\n')
    expect(bare.favicon).toBeNull()
    expect(scanShortcut('A.webloc', '<plist><dict></dict></plist>').favicon).toBeNull()
  })
  test('and where a .webloc points, and nothing for a note or a canvas', () => {
    const webloc = '<plist><dict><key>URL</key><string>https://a.example/?x=1&amp;y=2</string>'
    expect(scanShortcut('A.webloc', `${webloc}</dict></plist>`).address).toBe('https://a.example/?x=1&y=2')
    expect(scanNote('Plan.md', '# Plan').address).toBeNull()
    expect(scanCanvas('Board.canvas', '{}').address).toBeNull()
  })
})
