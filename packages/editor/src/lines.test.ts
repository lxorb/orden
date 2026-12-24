// @vitest-environment jsdom
import { deleteCharBackward, deleteCharForward } from '@codemirror/commands'
import type { StateCommand } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { after, refuses, turns } from '../test/notes'
import { deleteLine, insertLineAbove, joinLines, reverseLines, sortLines } from './lines'

const META = '---\nicon: list-checks\n---\n'
const TAGS = 'tags:\n  - b\n  - a'
describe('sorting lines', () => {
  turns(sortLines, [
    ['«pear\napple\nfig»', '«apple\nfig\npear»'],
    ['«b\na\n»c', '«a\nb»\nc'],
    ['«- [x] item 10\n- [ ] Item 2\n- item 1»', '«- item 1\n- [ ] Item 2\n- [x] item 10»'],
    ['Shopping\n\n- pear‸\n- apple\n- fig\n\nAfter', 'Shopping\n\n«- apple\n- fig\n- pear»\n\nAfter'],
    ['Groceries:\n- pear‸\n- apple', 'Groceries:\n«- apple\n- pear»'],
    ['- b‸\n  - x\n- a\n  - y', '«- a\n  - y\n- b\n  - x»'],
    ['«- b\n  - x\n- a\n  - y»', '- a\n  - y\n- b\n  - x'],
    ['- top\n  - z‸\n  - y\n- after', '- top\n«  - y\n  - z»\n- after'],
    ['1. pear‸\n2. apple\n3. fig', '«1. apple\n2. fig\n3. pear»'],
    ['«1. pear\n2. apple\n3. fig»', '1. apple\n2. fig\n3. pear'],
    ['- ‸b\n\n- a\n\nafter', '«- a\n\n- b»\n\nafter'],
    ['## Shop\nmilk\neg‸gs\nbread\n## Done\nsoap', '## Shop\nbread\neggs\nmilk\n## Done\nsoap'],
    ['Imports:\n\n```js\nimport b‸\nimport a\n```', 'Imports:\n\n```js\n«import a\nimport b»\n```'],
    ['- step\n  ```\n  b‸\n  a\n  ```\n- next', '- step\n  ```\n«  a\n  b»\n  ```\n- next'],
    ['a\n\n$$\nz = 1\n‸y = 2\n$$\n\nb', 'a\n\n$$\ny = 2\nz = 1\n$$\n\nb'],
    ['a\n\n<!--\nzeta\n‸alpha\n-->\n\nb', 'a\n\n<!--\nalpha\nzeta\n-->\n\nb'],
    ['| n | x |\n| - | - |\n| ‸2 | b |\n| 1 | a |', '| n | x |\n| - | - |\n| 1 | a |\n| 2 | b |'],
    [`${META}b‸\na`, `${META}«a\nb»`],
  ])
  refuses(sortLines, [
    'alone‸',
    '```js‸\nb\na\n```',
    'Imports:‸\n```js\nb\na\n```',
    'Groceries:‸\n- pear\n- apple',
    '| ‸n | x |\n| - | - |\n| 2 | b |\n| 1 | a |',
  ])
})
describe('sorting properties moves each key with the lines under it', () => {
  turns(sortLines, [
    [`---\n‸title: x\n${TAGS}\n---\n\npara`, `---\n${TAGS}\ntitle: x\n---\n\npara`],
    [`---\n«title: x\n${TAGS}»\n---\n\npara`, `---\n${TAGS}\ntitle: x\n---\n\npara`],
    ['---\n«z: 1\ntags:»\n  - b\na: 2\n---\n', '---\ntags:\n  - b\nz: 1\na: 2\n---\n'],
    [`---\ntags:\n  - b\n  «- a\nalpha»: 1\n---\n`, `---\nalpha: 1\n${TAGS}\n---\n`],
    ['---\ntags:\n  - b\n  - ‸a\naliases:\n  - P\n---\n', '---\ntags:\n  - a\n  - b\naliases:\n  - P\n---\n'],
  ])
  turns(reverseLines, [[`---\n‸title: x\n${TAGS}\n---\n\npara`, `---\n${TAGS}\ntitle: x\n---\n\npara`]])
})
describe('reversing lines', () => {
  const nine = Array.from({ length: 9 }, (_, at) => `${at + 2}. item${at + 1}`).join('\n')
  turns(reverseLines, [
    ['«one\ntwo\nthree»', '«three\ntwo\none»'],
    ['- a‸\n  - a1\n- b', '«- b\n- a\n  - a1»'],
    ['«- a\n  - a1\n- b»', '- b\n- a\n  - a1'],
    ['## Shop\nmilk\neg‸gs\nbread', '## Shop\nbread\neggs\nmilk'],
    ['```js\nimport b‸\nimport a\n```', '```js\n«import a\nimport b»\n```'],
  ])
  test('a child moves in when its item’s number grows a digit', () => {
    expect(after(`1. ‸item0\n   - child\n${nine}`, reverseLines)).toMatch(/\n10\. item0\n {4}- child»$/)
  })
})
describe('joining lines', () => {
  turns(joinLines, [
    ['one‸\n   two', 'one‸ two'],
    ['- one‸\n- [ ] two', '- one‸ two'],
    ['> one‸\n> two', '> one‸ two'],
    ['The answer is on page‸\n42. It says so there.', 'The answer is on page‸ 42. It says so there.'],
    ['- I moved here in‸\n  1999. Then I left.', '- I moved here in‸ 1999. Then I left.'],
    ['```py\nx = 1 \\‸\n- 2\n```', '```py\nx = 1 \\‸ - 2\n```'],
    ['«a\nb\nc»', '«a b c»'],
    ['«a\n\n- b\n\n\nc»', '«a b c»'],
    ['one‸\n\ntwo', 'one‸\ntwo'],
    ['‸\ntwo', '‸two'],
  ])
  refuses(joinLines, ['first\nlast‸'])
})
describe('a line above, and a line deleted', () => {
  turns(insertLineAbove, [
    ['one\n  two‸', 'one\n  ‸\n  two'],
    [`${META}# Title‸`, `${META}‸\n# Title`],
  ])
  turns(deleteLine, [
    ['one\ntw‸o\nthree', 'one\nth‸ree'],
    [`${META}# Tit‸le\nwords`, `${META}words‸`],
    ['a‸bc\n😀x', '‸😀x'],
  ])
  test('leave no half of an emoji to the next key', () => {
    for (const key of [deleteCharBackward, deleteCharForward] as unknown as StateCommand[])
      expect(after(after('zz\na‸bc\n😀x', deleteLine), key)).not.toMatch(/\p{Cs}/u)
  })
})
