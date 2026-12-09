// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import { drawnCell as html } from '../../test/cells'

describe('a table cell', () => {
  test.each([
    ['**Orden**', '<strong>Orden</strong>'],
    ['*maybe*', '<em>maybe</em>'],
    ['`pnpm dev`', '<code>pnpm dev</code>'],
    ['~~gone~~', '<del>gone</del>'],
    ['use **Orden** daily', 'use <strong>Orden</strong> daily'],
    ['**a** and *b*', '<strong>a</strong> and <em>b</em>'],
    ['**bold *and* both**', '<strong>bold <em>and</em> both</strong>'],
    ['just words', 'just words'],
    ['✅', '✅'],
    ['', ''],
    ['a \\| b', 'a | b'],
    ['`a \\| b`', '<code>a | b</code>'],
    ['`x` and \\| and `y \\| z`', '<code>x</code> and | and <code>y | z</code>'],
    ['`C:\\temp`', '<code>C:\\temp</code>'],
  ])('%j', (input, wanted) => expect(html(input)).toEqual(wanted))
  test('keeps text that only looks like markup as text', () => {
    expect(html('a < b & c')).toBe('a &lt; b &amp; c')
  })
})
describe('links in a cell', () => {
  test.each([
    ['[Orden](https://orden.so)', '<a href="https://orden.so">Orden</a>'],
    ['[tap](javascript:alert(1))', 'tap'],
  ])('%j', (input, wanted) => expect(html(input)).toEqual(wanted))
})
describe('a wikilink in a cell', () => {
  test.each([
    ['[[Note]]', '<a>Note</a>'],
    ['see [[Note\\|alias]] here', 'see <a>alias</a> here'],
  ])('%j', (input, wanted) => expect(html(input)).toEqual(wanted))
})
