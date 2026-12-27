import fc from 'fast-check'
import { describe, expect, test } from 'vitest'
import { edits } from '@orden/rooms/diff'
import { tokens } from '@orden/rooms/words'
import { calls } from '../../../scripts/growth'
import type { Edit } from './merge3'

function applied(old: string, list: readonly Edit[]): string {
  let out = ''
  let at = 0
  for (const edit of list) {
    expect(edit.from).toBeGreaterThanOrEqual(at)
    out += old.slice(at, edit.from) + edit.insert
    at = edit.to
  }
  return out + old.slice(at)
}
const line = fc
  .tuple(
    fc.constantFrom('- [ ] ', '- ', '', '# '),
    fc.array(fc.constantFrom('alpha', 'beta', 'milk', 'rent', 'a', 'x', 'é', '😀', ''), {
      maxLength: 4,
    }),
  )
  .map(([mark, words]) => `${mark}${words.join(' ')}\n`)
const text = fc.array(line, { maxLength: 8 }).map((lines) => lines.join(''))
test.each([
  ['Meet at 10:00, or 10:30.', ['Meet', 'at', '10:00', ',', 'or', '10:30', '.']],
  ['24.12. 3,50 1/2 v1.2', ['24.12', '.', '3,50', '1/2', 'v1.2']],
  ["don't well-known snake_case a@b.ch", ["don't", 'well-known', 'snake_case', 'a@b.ch']],
  ['tags: [one,two]', ['tags', ':', '[', 'one', ',', 'two', ']']],
  ['**bold**`code`~x~', ['*', '*', 'bold', '*', '*', '`', 'code', '`', '~', 'x', '~']],
  ['see https://a.b/c?d=e(f). a', ['see', 'https://a.b/c?d=e(f)', '.', 'a']],
  ['[a b](my/note.md) [[Plan 2|it]]', ['[', 'a', 'b', '](my/note.md', ')', '[[Plan 2', '|', 'it', ']', ']']],
  ['中文 กำลัง', ['中', '文', 'กำลัง']],
  ['🇩🇪🇨🇭👨‍👩‍👧👍🏽 e\u0301', ['🇩🇪', '🇨🇭', '👨‍👩‍👧', '👍🏽', 'e\u0301']],
])('the words of %s', (words, expected) => {
  expect(tokens(words).filter((one) => one.trim())).toEqual(expected)
})
test('property: the words of a text are the text', () => {
  const sign = fc.constantFrom(
    ...Array.from('a1é中:.,-@/_*[](|<> \n'),
    '](',
    '[[',
    'https://',
    '🇩',
    '👍',
    '🏽',
    '\u200d',
    '\u0301',
  )
  fc.assert(
    fc.property(fc.array(fc.oneof(sign, fc.string({ unit: 'binary' }))), (signs) => {
      expect(tokens(signs.join('')).join('')).toBe(signs.join(''))
    }),
    { numRuns: 2000 },
  )
})
describe('edits', () => {
  test('property: applied in order, makes the new text', () => {
    fc.assert(
      fc.property(text, text, (old, now) => {
        expect(applied(old, edits(old, now))).toBe(now)
      }),
      { numRuns: 1000 },
    )
  })
  test('a change of one word reads the words beside it', () => {
    const old = Array.from({ length: 20_000 }, (_, at) => `word${at}`).join(' ')
    const at = old.indexOf('word10000')
    const now = old.replace('word10000', 'another')
    expect(edits(old, now)).toEqual([{ from: at, to: at + 'word10000'.length, insert: 'another' }])
    expect(calls(() => edits(old, now.replace('another', 'other')))).toBeLessThan(5000)
  })
  test('a line added above another is added between lines, not inside one', () => {
    expect(edits('- call Ann\n', '- L call Ann z\n- call Ann\n')).toEqual([
      { from: 0, to: 0, insert: '- L call Ann z\n' },
    ])
  })
})
