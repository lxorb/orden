import { describe, expect, test } from 'vitest'
import { linearly } from '../../../scripts/growth'
import { namedBlock } from './block-names'
import fenceTable from './fence-table.json'
import { renderMarkdown } from './index'
import { blockIdOf, blockIds, rowsOf, withoutBlockIds } from './links'
import { blocksOf } from './note-blocks'
import { sectionOf } from './sections'

const block = (text: string, name = 'n') => sectionOf(text, { heading: null, block: name })
const windows = (text: string) => text.replace(/\n/g, '\r\n')
const unix = (text: string | null | undefined) => text?.replace(/\r/g, '') ?? null
const FENCE = '```\nx\n\ny\n```'
const TABLE = '| a | b |\n| - | - |\n| 1 | 2 |'

describe('a block name', () => {
  test.each([
    ['Some paragraph. ^abc123', 'abc123'],
    ['^on-its-own', 'on-its-own'],
    ['a^b', null],
    ['^abc in the middle', null],
    ['x^2^ is a superscript', null],
  ])('of %j is %j', (line, name) => {
    expect(blockIdOf(line)).toBe(name)
  })
  test.each([
    ['one ^a\n\ntwo ^b\n\nthree', ['a', 'b'], 'one\n\ntwo\n\nthree'],
    ['# Title\n\nWords, and x^2 as well.\n', [], '# Title\n\nWords, and x^2 as well.\n'],
    ['^on-its-own\n', ['on-its-own'], '\n'],
    ['```\nxor eax ^a\n```', [], '```\nxor eax ^a\n```'],
    ['a\n\n```\nx\n``` ^a\n\n# After\n', ['a'], 'a\n\n```\nx\n```\n\n# After\n'],
    ['``` ^a\ncode\n```\n', [], '``` ^a\ncode\n```\n'],
    ['> ```\n> code\n> ``` ^a\n> words\n', ['a'], '> ```\n> code\n> ```\n> words\n'],
    ['- a\n\n    ```\n    code\n    ``` ^a\n', ['a'], '- a\n\n    ```\n    code\n    ```\n'],
    ['---\nnote: Later ^a\n---\nLater ^b', ['b'], '---\nnote: Later ^a\n---\nLater'],
  ])('is found in %j and taken off with the space before it', (note, ids, without) => {
    for (const as of [unix, windows]) {
      expect(blockIds(as(note) ?? '').map((one) => one.id)).toEqual(ids)
      expect(unix(withoutBlockIds(as(note) ?? ''))).toBe(without)
    }
  })
  test('on a closing fence shows nowhere, and what only looks like one is code', () => {
    expect(renderMarkdown('> ```\n> code\n> ``` ^a\n> words\n')).toMatch(/<p>words/)
    expect(renderMarkdown('```\n``` ^a b\n```\n')).toContain('``` ^a b')
  })
  test.each(fenceTable as [string, string, string[]][])('%j', (note, shape, ids) => {
    const letters = rowsOf(note).map(({ code, line }) => (!code ? 'w' : code.fenced && code.first === line ? 'o' : 'c'))
    expect(letters.join('')).toBe(shape)
    expect(blockIds(note).map((one) => one.id)).toEqual(ids)
  })
  test.each([
    ['a\nb\n    c\n\nd', 'njjnn'],
    ['> a\nb\n- c\nd\n- e', 'njnjn'],
    ['# a\nb\n***\nc', 'nnnn'],
    ['a\n```\nb', 'nnj'],
    ['a\n| b | c |\n|---|---|\n| d |\n\ne', 'ntttnn'],
    ['- | b | c |\n  |---|---| %%x%%\n  | d %%y%% |\n- e', 'tttn'],
    ['a | b\n|---|\na\n|---|', 'njjj'],
  ])('%j is one paragraph where a line goes on, and a table row by row', (note, shape) => {
    expect(
      rowsOf(note)
        .map(({ joined, table }) => (table ? 't' : joined ? 'j' : 'n'))
        .join(''),
    ).toBe(shape)
  })
})
describe('the block a name stands for', () => {
  test.each([
    ['- one\n- two ^n\n  - two a\n- three\n\nafter\n', '- two\n  - two a'],
    ['- [ ] buy milk ^n\n- [ ] call mom\n', '- [ ] buy milk'],
    ['- a\n  - a1 ^n\n  - a2\n- b\n', '- a1'],
    ['- top\n  - parent ^n\n\t- child\n', '- parent\n  - child'],
    ['- Pay rent\n  by Friday ^n\n- Buy milk', '- Pay rent\n  by Friday'],
    ['- a\n  - b\n    more ^n\n- c', '- b\n  more'],
    ['- item ^n\n  $$\n  a\n\n  b\n  $$\n- next\n\nAfter\n', '- item\n  $$\n  a\n\n  b\n  $$'],
    ['1. Install: ^n\n\n   ```bash\n   npm i\n   ```\n2. Run\n', '1. Install:\n\n   ```bash\n   npm i\n   ```'],
    [`a\n\n${FENCE}\n\n^n\n\nb\n`, FENCE],
    ['| a |\n| - |\n\n^n\n\nb', '| a |\n| - |'],
    ['a\nb\n^n\n\nc', 'a\nb'],
    ['Shopping: ^n\n- milk\n\nAfter.\n', 'Shopping:'],
    ['- Pay rent\n\n  more about rent ^n\n- Buy milk\n', '  more about rent'],
    ['## Tasks\nPay rent by Friday ^n', 'Pay rent by Friday'],
    ['- a\n- b\n^n', '- a\n- b'],
    ['---\ntitle: Plan\n---\nFirst para ^n\n\nMore\n', 'First para'],
    ['---\nnote: Later ^n\n---\nLater ^n\n', 'Later'],
    [`---\ntags: a\n\nstatus: draft\n---\n${TABLE}\n\n^n\n`, TABLE],
    ['a\n\n```\nx\n``` ^n\n\n# After\n\nb\n', '```\nx\n```'],
    ['Intro\n\n    old code\n\n```js\nx\n``` ^n\n\nAfter\n', '```js\nx\n```'],
    ['Intro\n\n$$\na\n\nb\n$$\n\n^n\n\n# Next\n', '$$\na\n\nb\n$$'],
    [`Intro\n\n    code line\n\n${TABLE}\n\n^n\n`, TABLE],
    ['Intro\n## Goals ^n\nShip it.\n', '## Goals'],
    ['Run:\n```\na\n\nb\n```\n^n', 'Run:\n```\na\n\nb\n```'],
    ['```html\n<!-- nav -->\n```\n\n- Login --> Home\n\n^n\n', '- Login --> Home'],
    ['$$\nx\n$$\nmore\n\n^n\n', 'more'],
    ['Intro\n$$\nx\n$$\n^n\n', '$$\nx\n$$'],
    ['<pre>\none <b>x</b>\n\ntwo\n</pre>\n\n^n\n', '<pre>\none <b>x</b>\n\ntwo\n</pre>'],
    ['Example:\n\n````md\n```js\nx\n```\n```` ^n\n\nafter\n', '````md\n```js\nx\n```\n````'],
    ['Example:\n\n~~~md\n```js\nx\n```\n~~~ ^n\n\nafter\n', '~~~md\n```js\nx\n```\n~~~'],
    ['> Run:\n> ```\n> npm i\n> ```\n> then restart ^n\n', '> Run:\n> ```\n> npm i\n> ```\n> then restart'],
    ['- one\n- Install:\n  ```bash\n  npm i\n  ```\n\n^n\n', '- one\n- Install:\n  ```bash\n  npm i\n  ```'],
    ['- a\n  ## Sub\n  text\n\n^n\n', '- a\n  ## Sub\n  text'],
    ['- a\n  > q\n\n^n\n', '- a\n  > q'],
    ['Intro\n- a\n- b\n\n^n\n', '- a\n- b'],
    ['- milk\n\n- eggs\n\n- bread\n\n^n\n', '- milk\n\n- eggs\n\n- bread'],
    ['- milk\n\n  the oat one\n- eggs\n\n^n\n', '- milk\n\n  the oat one\n- eggs'],
    ['Steps:\n1. a\n2. Run:\n   ```\n   x\n   ```\n\n^n\n', '1. a\n2. Run:\n   ```\n   x\n   ```'],
    ['Para ^n\n***\nNext para\n', 'Para\n***\nNext para'],
    ['Title ^n\n===\nNext para\n', 'Title\n===\nNext para'],
    ['Title\n---\nPara ^n\nmore\n', 'Title\n---\nPara\nmore'],
  ])('in %j', (note, wanted) => {
    expect(block(note)).toBe(wanted)
    expect(unix(block(windows(note)))).toBe(wanted)
  })
})
describe('naming a block', () => {
  const COMMENT = '<!--\nDraft quote:\n> Old wording here\nmore notes\n-->'
  test.each<[source: string, line: number, wanted: string, holds?: string]>([
    ['Steps:\n\n- a\n- b\n- c\n\nAfter.\n', 3, 'Steps:\n\n- a\n- b ^n\n- c\n\nAfter.\n', '- b'],
    ['- a\n  - b\n- c', 0, '- a ^n\n  - b\n- c', '- a\n  - b'],
    ['Packing list:\n- passport\n- socks', 0, 'Packing list: ^n\n- passport\n- socks', 'Packing list:'],
    ['- Pay rent\n  by Friday\n- Buy milk', 0, '- Pay rent\n  by Friday ^n\n- Buy milk', '- Pay rent\n  by Friday'],
    ['- milk from the\n  corner shop\n- eggs\n', 1, '- milk from the\n  corner shop ^n\n- eggs\n'],
    [
      '1. Install:\n   ```\n   npm i\n\n   run\n   ```\n2. Run\n',
      0,
      '1. Install: ^n\n   ```\n   npm i\n\n   run\n   ```\n2. Run\n',
    ],
    ['1. Install:\n   ```\n   npm i\n   ```\n2. Run\n', 2, '1. Install: ^n\n   ```\n   npm i\n   ```\n2. Run\n'],
    ['1. Install:\n\n   ```\n   npm i\n   ```\n2. Run\n', 3, '1. Install: ^n\n\n   ```\n   npm i\n   ```\n2. Run\n'],
    [
      '1. Install:\n\n   Run this:\n\n   ```\n   npm i\n   ```\n2. Next\n',
      5,
      '1. Install: ^n\n\n   Run this:\n\n   ```\n   npm i\n   ```\n2. Next\n',
    ],
    [
      '1. Install\n   ## Notes\n   ```\n   x\n   ```\n2. Next\n',
      0,
      '1. Install ^n\n   ## Notes\n   ```\n   x\n   ```\n2. Next\n',
    ],
    ['- config:\n  ```yaml\n  - one\n  ```\n- next\n', 0, '- config: ^n\n  ```yaml\n  - one\n  ```\n- next\n'],
    ['- item\n  $$\n  x\n  $$\n- next\n', 2, '- item ^n\n  $$\n  x\n  $$\n- next\n'],
    ['- a\n  | x |\n  | - |\n  | 1 |\n- b\n', 2, '- a ^n\n  | x |\n  | - |\n  | 1 |\n- b\n'],
    [
      '- Install\n  with npm:\n  ```\n  npm i\n  ```\n- Run\n',
      1,
      '- Install\n  with npm: ^n\n  ```\n  npm i\n  ```\n- Run\n',
    ],
    ['- a\n\n  more about a\n  ```\n  x\n  ```\n- b\n', 2, '- a\n\n  more about a ^n\n  ```\n  x\n  ```\n- b\n'],
    [
      '- Data:\n\n  | a |\n  | - |\n  | 1 |\n- Next\n',
      2,
      '- Data:\n\n  | a |\n  | - |\n  | 1 |\n\n  ^n\n- Next\n',
      '  | a |\n  | - |\n  | 1 |',
    ],
    ['- Prices\n\n\t| a |\n\t| - |\n\t| 1 |\n', 4, '- Prices\n\n\t| a |\n\t| - |\n\t| 1 |\n\n\t^n\n'],
    ['1. Step one\n\n   ---\n\n2. Step two\n', 2, '1. Step one\n\n   ---\n\n   ^n\n\n2. Step two\n'],
    ['1. Install\n\n  ```\n  npm i\n  ```\n\nAfter\n', 3, '1. Install\n\n  ```\n  npm i\n  ```\n\n^n\n\nAfter\n'],
    [
      '1. Install:\n```\nnpm i\n```\n2. Run:\n',
      2,
      '1. Install:\n```\nnpm i\n```\n\n^n\n\n2. Run:\n',
      '```\nnpm i\n```',
    ],
    [
      '- Set:\n```json\n{\n  "port": 8080\n}\n```\n\nAfter.\n',
      3,
      '- Set:\n```json\n{\n  "port": 8080\n}\n```\n\n^n\n\nAfter.\n',
    ],
    ['Pay rent\n## Later\nmore', 0, 'Pay rent ^n\n## Later\nmore', 'Pay rent'],
    ['words\nmore\n\nb\n', 0, 'words\nmore ^n\n\nb\n', 'words\nmore'],
    [`a\n\n${FENCE}\n\nb\n`, 2, `a\n\n${FENCE}\n\n^n\n\nb\n`, FENCE],
    ['para\n```\nx\n```\n\nafter', 0, 'para ^n\n```\nx\n```\n\nafter', 'para'],
    ['para\n```\nx\n```\n\nafter', 2, 'para\n```\nx\n```\n\n^n\n\nafter', '```\nx\n```'],
    ['## Install\n```\nnpm i\n```\n\nThen\n', 2, '## Install\n```\nnpm i\n```\n\n^n\n\nThen\n', '```\nnpm i\n```'],
    [`\`\`\`\nnpm i\n\`\`\`\n${TABLE}\n\nEnd\n`, 3, `\`\`\`\nnpm i\n\`\`\`\n${TABLE}\n\n^n\n\nEnd\n`, TABLE],
    [
      '````md\n```js\nx\n\n```\n````\n\nafter\n',
      0,
      '````md\n```js\nx\n\n```\n````\n\n^n\n\nafter\n',
      '````md\n```js\nx\n\n```\n````',
    ],
    ['    a\n\n```\nb\n```\n\nafter\n', 0, '    a\n\n^n\n\n```\nb\n```\n\nafter\n', '    a'],
    ['para\n\n| a |\n| - |\n| 1 |\n', 2, 'para\n\n| a |\n| - |\n| 1 |\n\n^n\n', '| a |\n| - |\n| 1 |'],
    [
      '<!-- a -->\n\n# W\n\nM.\n\n| S |\n| - |\n| 1 --> 2 |\n\nAfter.\n',
      8,
      '<!-- a -->\n\n# W\n\nM.\n\n| S |\n| - |\n| 1 --> 2 |\n\n^n\n\nAfter.\n',
      '| S |\n| - |\n| 1 --> 2 |',
    ],
    ['---\n\nb', 0, '---\n\n^n\n\nb', '---'],
    ['para\n***\n\nb', 0, 'para\n***\n\n^n\n\nb', 'para\n***'],
    ['Title\n---\n\nb', 0, 'Title\n---\n\n^n\n\nb', 'Title\n---'],
    ['Title\n---\nmore words\n', 0, 'Title\n---\nmore words ^n\n', 'Title\n---\nmore words'],
    ['Title\n===\n\nb', 0, 'Title\n===\n\n^n\n\nb', 'Title\n==='],
    ['Intro\nline two\n===\nrest', 0, 'Intro\nline two\n===\nrest ^n', 'Intro\nline two\n===\nrest'],
    ['Intro\n$$\na\n\nb\n$$\n\n# Next\n', 0, 'Intro ^n\n$$\na\n\nb\n$$\n\n# Next\n', 'Intro'],
    ['Intro\n$$\na\n\nb\n$$\n\n# Next\n', 3, 'Intro\n$$\na\n\nb\n$$\n\n^n\n\n# Next\n', '$$\na\n\nb\n$$'],
    ['$$\n- x + y\n$$\n', 1, '$$\n- x + y\n$$\n\n^n\n', '$$\n- x + y\n$$'],
    ['<pre>\none <b>x</b>\n\ntwo\n</pre>\n', 1, '<pre>\none <b>x</b>\n\ntwo\n</pre>\n\n^n\n'],
    ['<!--\n# Draft\n\nb\n-->\n', 1, '<!--\n# Draft\n\nb\n-->\n\n^n\n'],
    [`Intro\n\n${COMMENT}\n\nAfter\n`, 2, `Intro\n\n${COMMENT}\n\n^n\n\nAfter\n`, COMMENT],
    [
      'Docs are at\n    <https://example.com>\n',
      1,
      'Docs are at\n    <https://example.com>\n\n^n\n',
      'Docs are at\n    <https://example.com>',
    ],
    ['Some text\n> quoted\n', 0, 'Some text ^n\n> quoted\n', 'Some text'],
    [
      'Start:\n> [!warning] Back up\n> It wipes.\n\nNext\n',
      2,
      'Start:\n> [!warning] Back up\n> It wipes. ^n\n\nNext\n',
      '> [!warning] Back up\n> It wipes.',
    ],
    [
      'Intro\n> quote here\n<!--\n- x\n-->\n\nAfter\n',
      1,
      'Intro\n> quote here ^n\n<!--\n- x\n-->\n\nAfter\n',
      '> quote here',
    ],
    [
      '> Run:\n> ```\n> npm i\n> ```\n> then\n',
      1,
      '> Run:\n> ```\n> npm i\n> ```\n> then ^n\n',
      '> Run:\n> ```\n> npm i\n> ```\n> then',
    ],
  ])('of %j at line %i', (source, line, wanted, holds) => {
    expect(namedBlock(source, line, () => 'n')).toEqual({ id: 'n', source: wanted })
    expect(namedBlock(windows(source), line, () => 'n')?.source).toBe(windows(wanted))
    expect(namedBlock(windows(`x\n\n${source.trimEnd()}`), line + 2, () => 'n')?.source).not.toMatch(/(?<!\r)\n/)
    if (holds === undefined) expect(block(wanted)).not.toBeNull()
    else expect(block(wanted)).toBe(holds)
  })
  test.each([
    ['- a ^old\n- b', 0],
    ['- a\n  by ^old\n- b', 0],
    ['words ^old\n', 0],
    ['para\n\n^old\n\nb', 0],
    ['a\n\n```\nx\n```\n\n^old\n', 2],
    ['a\n\n```\nx\n``` ^old\n\n# After\n', 2],
  ])('of %j at line %i that has a name changes nothing', (source, line) => {
    expect(namedBlock(source, line, () => 'n')).toEqual({ id: 'old', source })
  })
  test.each([
    ['# Plan\n\n## Tasks\n- Buy milk', 2],
    ['---\nt: x\n---\n\nb\n', 1],
    ['a', 5],
  ])('of %j at line %i is refused: a heading, front matter, no line', (source, line) => {
    expect(namedBlock(source, line, () => 'n')).toBeNull()
  })
})
describe('the blocks a note offers', () => {
  const listed = (text: string) => blocksOf(text).map((one) => [one.line, one.text, one.id])
  test.each<[string, [number, string, string | null][]]>([
    [
      'Steps:\n\n- Buy milk\n- Pay rent ^p',
      [
        [0, 'Steps:', null],
        [2, 'Buy milk', null],
        [3, 'Pay rent', 'p'],
      ],
    ],
    ['---\ntags:\n  - work\n---\nFirst para\n', [[4, 'First para', null]]],
    [
      '    code line\n\nAfter\n',
      [
        [0, 'code line', null],
        [2, 'After', null],
      ],
    ],
    [
      '## Later\nAn idea ^idea',
      [
        [0, 'Later', null],
        [1, 'An idea', 'idea'],
      ],
    ],
    [
      'a\n\n```\nx\n``` ^n\n',
      [
        [0, 'a', null],
        [2, '```', 'n'],
      ],
    ],
    [
      `a\n\n${FENCE}\n\n^n\n\nb\n`,
      [
        [0, 'a', null],
        [2, '```', 'n'],
        [10, 'b', null],
      ],
    ],
    ['Para\n***\nNext para\n', [[0, 'Para', null]]],
  ])('%j', (note, wanted) => {
    expect(listed(note)).toEqual(wanted)
    expect(listed(windows(note))).toEqual(wanted)
  })
  test.each([
    [
      '- a\n- b\n^all',
      [
        [0, 'all'],
        [1, null],
      ],
    ],
    [
      'para ^a\n```\nx\n```\n\n^b\n\nAfter\n',
      [
        [0, 'a'],
        [1, 'b'],
        [7, null],
      ],
    ],
    [
      'Intro\n$$\na\n\nb\n$$\n\n# Next\n\ntext\n',
      [
        [0, null],
        [1, null],
        [7, null],
        [9, null],
      ],
    ],
    [
      'Start:\n> [!warning] Back up\n> It wipes.\n\nNext\n',
      [
        [0, null],
        [1, null],
        [4, null],
      ],
    ],
    ['<pre>\none <b>x</b>\n\ntwo\n</pre>\n\n^p\n', [[0, 'p']]],
    [
      '````md\n```js\nx\n\n```\n````\n\n^n\n\nafter\n',
      [
        [0, 'n'],
        [9, null],
      ],
    ],
    [
      '1. Install\n2. Run:\n\n   ```sh\n   make\n   ```\n3. Done\n',
      [
        [0, null],
        [1, null],
        [3, null],
        [6, null],
      ],
    ],
  ])('%j, by line and name', (note, wanted) => {
    expect(blocksOf(note).map((one) => [one.line, one.id])).toEqual(wanted)
  })
  test('are read in linear time, however many names or openers nothing closes', () => {
    expect(linearly((count) => blocksOf('Words\n\n^n\n\n'.repeat(count)), 2000)).toHaveLength(2000)
    expect(linearly((count) => blocksOf(`${'$$\nx\n\n'.repeat(count)}end\n`), 3000)).toHaveLength(3001)
  })
})
